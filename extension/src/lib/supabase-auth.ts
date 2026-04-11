import { createClient, type Session, type SupabaseClient, type User } from "@supabase/supabase-js";
import {
  authSessionSchema,
  type AuthProvider,
  type AuthSession,
  parseOAuthCallbackUrl,
} from "@lecturescribe/shared";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

let supabaseClient: SupabaseClient | null = null;

const hasIdentityApi = () =>
  typeof chrome !== "undefined" &&
  Boolean(chrome.identity?.getRedirectURL) &&
  Boolean(chrome.identity?.launchWebAuthFlow);

const ensureConfigured = () => {
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Google sign-in is not configured for this build yet.");
  }

  if (!hasIdentityApi()) {
    throw new Error("Google sign-in is not available in this extension context.");
  }
};

const getSupabaseClient = () => {
  ensureConfigured();

  if (!supabaseClient) {
    supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false,
        flowType: "pkce",
      },
    });
  }

  return supabaseClient;
};

const normalizeProviders = (providers: Iterable<string | null | undefined>) => {
  const values = new Set<AuthProvider>();

  for (const provider of providers) {
    if (provider === "email" || provider === "google") {
      values.add(provider);
    }
  }

  return [...values];
};

const mapAuthSession = (session: Session, user: User): AuthSession => {
  const authProviders = normalizeProviders([
    ...((user.app_metadata?.providers as string[] | undefined) ?? []),
    user.app_metadata?.provider as string | undefined,
    ...((user.identities ?? []).map((identity) => identity.provider) as Array<string | undefined>),
  ]);

  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: new Date((session.expires_at ?? 0) * 1000).toISOString(),
    user: {
      id: user.id,
      email: user.email ?? "",
      emailVerified: Boolean(user.email_confirmed_at),
      authProviders,
      hasPassword: authProviders.includes("email"),
    },
  };
};

const buildGoogleAuthError = (error: unknown) => {
  if (error instanceof Error) {
    if (/user interaction required/i.test(error.message) || /canceled/i.test(error.message)) {
      return "Google sign-in was canceled before it finished.";
    }

    if (/manual linking/i.test(error.message)) {
      return "Google account linking is not enabled in Supabase yet. Turn on manual linking in Authentication settings and try again.";
    }

    if (/already linked|identity is already/i.test(error.message)) {
      return "That Google account is already connected to a LectureScribe account.";
    }

    if (/authorization page could not be loaded|auth page couldn't be loaded/i.test(error.message)) {
      const callbackUrl = hasIdentityApi()
        ? chrome.identity.getRedirectURL("supabase-auth")
        : "https://YOUR_EXTENSION_ID.chromiumapp.org/supabase-auth";

      return `Google sign-in could not load the provider page. In Supabase, enable the Google provider and add ${callbackUrl} to Authentication -> URL Configuration, then reload the extension.`;
    }

    return error.message;
  }

  return "Unable to sign in with Google.";
};

export const isGoogleAuthConfigured = () =>
  Boolean(supabaseUrl && supabaseAnonKey && hasIdentityApi());

export const clearGoogleOAuthState = async () => {
  supabaseClient = null;
};

const createAuthSession = (session: Session, user: User) => authSessionSchema.parse(mapAuthSession(session, user));

const launchGoogleFlow = async (url: string) => {
  const callbackUrl = await chrome.identity.launchWebAuthFlow({
    url,
    interactive: true,
  });

  if (!callbackUrl) {
    throw new Error("Google sign-in was canceled before it returned to LectureScribe.");
  }

  return callbackUrl;
};

const completeGoogleFlow = async (supabase: SupabaseClient, callbackUrl: string) => {
  const parsed = parseOAuthCallbackUrl(callbackUrl);
  if (!parsed.ok) {
    throw new Error(parsed.description);
  }

  const exchanged = await supabase.auth.exchangeCodeForSession(parsed.code);
  if (exchanged.error) {
    throw exchanged.error;
  }

  if (!exchanged.data.session || !exchanged.data.user) {
    throw new Error("Google sign-in did not return a valid LectureScribe session.");
  }

  const authSession = createAuthSession(exchanged.data.session, exchanged.data.user);
  if (!authSession.user.emailVerified) {
    throw new Error("Google sign-in completed, but the account email is not verified.");
  }

  return authSession;
};

const hydrateSupabaseSession = async (authSession: AuthSession) => {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.auth.setSession({
    access_token: authSession.accessToken,
    refresh_token: authSession.refreshToken,
  });

  if (error) {
    throw error;
  }

  if (!data.session || !data.user) {
    throw new Error("LectureScribe could not rehydrate the Google auth session.");
  }

  return supabase;
};

export const signInWithGoogle = async () => {
  try {
    const supabase = getSupabaseClient();
    const redirectTo = chrome.identity.getRedirectURL("supabase-auth");
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo,
        scopes: "email profile",
        queryParams: {
          access_type: "offline",
          prompt: "select_account",
        },
        skipBrowserRedirect: true,
      },
    });

    if (error) {
      throw error;
    }

    if (!data.url) {
      throw new Error("Google sign-in could not be started.");
    }

    const callbackUrl = await launchGoogleFlow(data.url);
    return await completeGoogleFlow(supabase, callbackUrl);
  } catch (error) {
    throw new Error(buildGoogleAuthError(error));
  }
};

export const linkGoogleIdentity = async (currentSession: AuthSession) => {
  try {
    const supabase = await hydrateSupabaseSession(currentSession);
    const redirectTo = chrome.identity.getRedirectURL("supabase-auth");
    const { data, error } = await supabase.auth.linkIdentity({
      provider: "google",
      options: {
        redirectTo,
        scopes: "email profile",
        queryParams: {
          access_type: "offline",
          prompt: "select_account",
        },
        skipBrowserRedirect: true,
      },
    });

    if (error) {
      throw error;
    }

    if (!data.url) {
      throw new Error("Google account linking could not be started.");
    }

    const callbackUrl = await launchGoogleFlow(data.url);
    return await completeGoogleFlow(supabase, callbackUrl);
  } catch (error) {
    throw new Error(buildGoogleAuthError(error));
  }
};
