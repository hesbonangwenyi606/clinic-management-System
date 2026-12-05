export type Patient = {
  id: string;
  patientNumber: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  createdAt: string;
};

export type Visit = {
  id: string;
  visitNumber: string;
  type: string;
  status: string;
  reason?: string;
  arrivedAt: string;
  patient: Pick<Patient, 'patientNumber' | 'firstName' | 'lastName'> & {
    phone?: string | null;
  };
};
