export const triageVitals = {
  temperature: { label: 'Temperature', unit: '°C', min: 25, max: 45, step: '0.1' },
  systolic: { label: 'Systolic BP', unit: 'mmHg', min: 30, max: 300, step: '1' },
  diastolic: { label: 'Diastolic BP', unit: 'mmHg', min: 10, max: 200, step: '1' },
  pulse: { label: 'Pulse', unit: 'bpm', min: 10, max: 300, step: '1' },
  respiratoryRate: { label: 'Respiratory rate', unit: 'breaths/min', min: 0, step: '1' },
  oxygen: { label: 'Oxygen saturation', unit: '%', min: 1, max: 100, step: '1' },
  weight: { label: 'Weight', unit: 'kg', min: 0.1, max: 700, step: '0.1' },
  height: { label: 'Height', unit: 'cm', min: 0.1, step: '0.1' },
  rbs: { label: 'Random blood sugar (RBS)', unit: 'mmol/L', min: 0, step: 'any' },
};

export function formatTriageVital(key: string, value: string | number) {
  const vital = triageVitals[key as keyof typeof triageVitals];
  return vital ? `${vital.label}: ${value}${vital.unit === '%' ? '' : ' '}${vital.unit}` : `${key}: ${value}`;
}
