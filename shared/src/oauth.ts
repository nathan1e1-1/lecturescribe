export type OAuthCallbackSuccess = {
  ok: true;
  code: string;
};

export type OAuthCallbackFailure = {
  ok: false;
  error: string;
  description: string;
};

export type OAuthCallbackResult = OAuthCallbackSuccess | OAuthCallbackFailure;

const decodeParam = (value: string | null) => {
  if (!value) {
    return "";
  }

  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    return value;
  }
};

export const parseOAuthCallbackUrl = (callbackUrl: string): OAuthCallbackResult => {
  const url = new URL(callbackUrl);
  const query = url.searchParams;
  const hash = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash);
  const params = new URLSearchParams();

  query.forEach((value, key) => params.set(key, value));
  hash.forEach((value, key) => {
    if (!params.has(key)) {
      params.set(key, value);
    }
  });

  const code = params.get("code");
  if (code) {
    return {
      ok: true,
      code,
    };
  }

  const error = decodeParam(params.get("error")) || "oauth_failed";
  const description =
    decodeParam(params.get("error_description")) ||
    "Google sign-in did not return an authorization code.";

  return {
    ok: false,
    error,
    description,
  };
};
