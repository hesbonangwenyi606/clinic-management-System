import type { ComponentProps } from 'react';

type InputProps = Pick<
  ComponentProps<'input'>,
  'name' | 'defaultValue' | 'required' | 'placeholder'
>;

function allowExistingValue(
  pattern: string,
  value: InputProps['defaultValue'],
) {
  if (
    typeof value !== 'string' ||
    !value ||
    new RegExp('^(?:' + pattern + ')$', 'u').test(value)
  )
    return pattern;
  const exactValue = Array.from(
    value,
    (character) => '\\u{' + character.codePointAt(0)!.toString(16) + '}',
  ).join('');
  return pattern + '|' + exactValue;
}

export function PatientNameInput(props: InputProps) {
  return (
    <input
      {...props}
      maxLength={80}
      pattern={allowExistingValue('\\p{L}[\\p{L}\\p{M}]*', props.defaultValue)}
      title="Use letters only"
      onChange={(event) => {
        const input = event.currentTarget;
        const letters = input.value
          .replace(/[^\p{L}\p{M}]/gu, '')
          .replace(/^\p{M}+/u, '');
        if (input.value !== letters) input.value = letters;
      }}
    />
  );
}

export function PatientDigitsInput(props: InputProps) {
  const isAge = props.name === 'age';
  return (
    <input
      {...props}
      inputMode={isAge ? 'numeric' : 'tel'}
      pattern={allowExistingValue(
        isAge ? '[0-9]{1,3}' : '\\+?[0-9]{7,13}',
        props.defaultValue,
      )}
      maxLength={isAge ? 3 : 14}
      title={
        isAge
          ? 'Enter up to 3 digits'
          : 'Enter 7 to 13 digits, optionally starting with +'
      }
      onChange={(event) => {
        const input = event.currentTarget;
        const prefix = !isAge && input.value.startsWith('+') ? '+' : '';
        const value =
          prefix + input.value.replace(/[^0-9]/g, '').slice(0, isAge ? 3 : 13);
        if (input.value !== value) input.value = value;
      }}
    />
  );
}

export const patientActionLabels = {
  EMERGENCY: 'Emergency',
  URGENT: 'Urgent',
  ROUTINE: 'Routine',
};

export type PatientAction = keyof typeof patientActionLabels;

export function PatientActionInput({
  value,
  required = true,
}: {
  value?: PatientAction | null;
  required?: boolean;
}) {
  return (
    <label>
      Patient Action
      <select
        name="patientAction"
        defaultValue={value ?? ''}
        required={required}
      >
        <option value="" disabled={required}>
          {required ? 'Select patient action' : 'Not specified'}
        </option>
        {Object.entries(patientActionLabels).map(([action, label]) => (
          <option key={action} value={action}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
