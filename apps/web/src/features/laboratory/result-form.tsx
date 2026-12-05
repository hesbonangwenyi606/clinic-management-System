'use client';

import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '../../components/ui/button';

const resultSchema = z.object({
  result: z.string().trim().min(1, 'Enter the final result.').max(10000),
});

export default function ResultForm({
  disabled,
  onSave,
}: {
  disabled: boolean;
  onSave: (result: string) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof resultSchema>>({ defaultValues: { result: '' } });
  return (
    <form
      className="inline-form"
      onSubmit={handleSubmit(async (values) => {
        const result = resultSchema.safeParse(values);
        if (!result.success) {
          setError(
            'result',
            { message: result.error.issues[0]?.message },
            { shouldFocus: true },
          );
          return;
        }
        await onSave(result.data.result);
      })}
    >
      <label>
        Final result
        <textarea
          {...register('result')}
          required
          maxLength={10000}
          aria-invalid={!!errors.result}
        />
        {errors.result && <span role="alert">{errors.result.message}</span>}
      </label>
      <Button disabled={disabled || isSubmitting} type="submit">
        Save final result
      </Button>
    </form>
  );
}
