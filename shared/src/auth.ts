import { z } from "zod";

import { lectureDocumentSchema } from "./lecture";

const emailSchema = z.string().trim().email().max(320);
const passwordSchema = z.string().min(8).max(128);
const jwtSchema = z.string().trim().regex(/^[^.]+\.[^.]+\.[^.]+$/);
export const authProviderSchema = z.enum(["email", "google"]);
export type AuthProvider = z.infer<typeof authProviderSchema>;

export const authCredentialsSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});
export type AuthCredentials = z.infer<typeof authCredentialsSchema>;

export const resetPasswordSchema = z.object({
  email: emailSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const refreshSessionSchema = z.object({
  refreshToken: z.string().trim().min(1).max(4096),
});
export type RefreshSessionInput = z.infer<typeof refreshSessionSchema>;

export const signOutSchema = z.object({
  refreshToken: z.string().trim().min(1).max(4096).optional(),
});
export type SignOutInput = z.infer<typeof signOutSchema>;

export const setPasswordSchema = z.object({
  password: passwordSchema,
});
export type SetPasswordInput = z.infer<typeof setPasswordSchema>;

export const authUserSchema = z.object({
  id: z.string().uuid(),
  email: emailSchema,
  emailVerified: z.boolean(),
  authProviders: z.array(authProviderSchema).min(1),
  hasPassword: z.boolean(),
});
export type AuthUser = z.infer<typeof authUserSchema>;

const legacyAuthUserSchema = z.object({
  id: z.string().uuid(),
  email: emailSchema,
  emailVerified: z.boolean(),
});

export const authSessionSchema = z.object({
  accessToken: jwtSchema,
  refreshToken: z.string().trim().min(1),
  expiresAt: z.string().min(1),
  user: authUserSchema,
});
export type AuthSession = z.infer<typeof authSessionSchema>;

const legacyAuthSessionSchema = z.object({
  accessToken: jwtSchema,
  refreshToken: z.string().trim().min(1),
  expiresAt: z.string().min(1),
  user: legacyAuthUserSchema,
});

export const authSessionEnvelopeSchema = z.object({
  session: authSessionSchema,
});
export type AuthSessionEnvelope = z.infer<typeof authSessionEnvelopeSchema>;

export const authUserEnvelopeSchema = z.object({
  user: authUserSchema,
});
export type AuthUserEnvelope = z.infer<typeof authUserEnvelopeSchema>;

export const authStatusSchema = z.object({
  ok: z.literal(true),
  message: z.string().min(1),
});
export type AuthStatus = z.infer<typeof authStatusSchema>;

export const parseStoredAuthSession = (value: unknown) => {
  const result = authSessionSchema.safeParse(value);
  if (result.success) {
    return result.data;
  }

  const legacy = legacyAuthSessionSchema.safeParse(value);
  if (!legacy.success) {
    return null;
  }

  return {
    ...legacy.data,
    user: {
      ...legacy.data.user,
      authProviders: ["email"],
      hasPassword: true,
    },
  } satisfies AuthSession;
};

export const updateDocumentTitleSchema = z.object({
  title: z.string().trim().min(1).max(160),
});
export type UpdateDocumentTitleInput = z.infer<typeof updateDocumentTitleSchema>;

export const importLocalDocumentsSchema = z.object({
  documents: z.array(lectureDocumentSchema).max(250),
});
export type ImportLocalDocumentsInput = z.infer<typeof importLocalDocumentsSchema>;
