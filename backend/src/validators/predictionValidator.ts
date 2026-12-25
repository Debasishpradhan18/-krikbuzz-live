import { z } from 'zod';

export const submitPredictionSchema = z.object({
  innings: z.coerce
    .number({ invalid_type_error: 'Innings must be a number' })
    .int()
    .min(1, 'Innings must be 1 or 2')
    .max(2, 'Innings must be 1 or 2'),
  over: z.coerce
    .number({ invalid_type_error: 'Over must be a number' })
    .int()
    .min(0, 'Over must be between 0 and 19')
    .max(19, 'Over must be between 0 and 19'),
  bucket: z.enum(['0-5', '6-10', '11+'], {
    errorMap: () => ({ message: 'Bucket must be one of: 0-5, 6-10, 11+' }),
  }),
});

export type SubmitPredictionInput = z.infer<typeof submitPredictionSchema>;
