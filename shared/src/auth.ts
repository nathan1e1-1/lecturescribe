import { z } from "zod";

import { lectureDocumentSchema } from "./lecture";

const emailSchema = z.string().trim().email().max(320);
const passwordSchema = z.string().min(8).max(128);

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

export const authUserSchema = z.object({
  id: z.string().uuid(),
  email: emailSchema,
  emailVerified: z.boolean(),
});
export type AuthUser = z.infer<typeof authUserSchema>;

export const authSessionSchema = z.object({
  accessToken: z.string().trim().min(1),
  refreshToken: z.string().trim().min(1),
  expiresAt: z.string().min(1),
  user: authUserSchema,
});
export type AuthSession = z.infer<typeof authSessionSchema>;

export const authSessionEnvelopeSchema = z.object({
  session: authSessionSchema,
});
export type AuthSessionEnvelope = z.infer<typeof authSessionEnvelopeSchema>;

export const authStatusSchema = z.object({
  ok: z.literal(true),
  message: z.string().min(1),
});
export type AuthStatus = z.infer<typeof authStatusSchema>;

export const updateDocumentTitleSchema = z.object({
  title: z.string().trim().min(1).max(160),
});
export type UpdateDocumentTitleInput = z.infer<typeof updateDocumentTitleSchema>;

export const importLocalDocumentsSchema = z.object({
  documents: z.array(lectureDocumentSchema).max(250),
});
export type ImportLocalDocumentsInput = z.infer<typeof importLocalDocumentsSchema>;
