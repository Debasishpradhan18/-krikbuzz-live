import { z } from 'zod';

export function sanitizeChatText(raw: string): string {
  // Strip <script>...</script> blocks and any HTML tags while preserving normal text/punctuation
  const withoutScripts = raw.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const withoutTags = withoutScripts.replace(/<\/?[a-zA-Z][^>]*>/g, '');
  return withoutTags.replace(/\s+/g, ' ').trim();
}

export const sendChatSchema = z.object({
  text: z
    .string({ required_error: 'Message text is required' })
    .transform((v) => sanitizeChatText(v))
    .refine((v) => v.length >= 1, {
      message: 'Message text cannot be empty',
    })
    .refine((v) => v.length <= 500, {
      message: 'Message text must not exceed 500 characters',
    }),
});

export type SendChatInput = z.infer<typeof sendChatSchema>;
