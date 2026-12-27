import { z } from 'zod';

export function sanitizeChatText(raw: string): string {
  // Iteratively strip <script>...</script> blocks first, then remaining HTML tags
  let current = raw;
  let previous = '';
  while (current !== previous) {
    previous = current;
    let scriptPassPrev = '';
    while (current !== scriptPassPrev) {
      scriptPassPrev = current;
      current = current.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    }
    current = current.replace(/<\/?[a-zA-Z!/?][^>]*>/g, '');
  }
  return current.replace(/\s+/g, ' ').trim();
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
