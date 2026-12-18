export type UserRole = 'EMPLOYEE' | 'TRAINER';
export type TrainingStatus = 'OPEN' | 'CLOSED';
export type EnrollmentStatus = 'ENROLLED' | 'COMPLETED' | 'CANCELLED';

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  department: string | null;
  createdAt: string;
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  name: string;
}

export interface TrainingProgram {
  id: string;
  title: string;
  description: string;
  category: string;
  location: string;
  startDate: string;
  endDate: string;
  seatLimit: number;
  status: TrainingStatus;
  trainerId: string;
  trainerName: string;
  trainerEmail: string;
  enrolledCount: number;
  availableSeats: number;
  isFull: boolean;
  isOwner: boolean;
  myEnrollmentId: string | null;
  myEnrollmentStatus: EnrollmentStatus | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeEnrollmentView {
  id: string;
  trainingId: string;
  trainingTitle: string;
  trainingCategory: string;
  trainingLocation: string;
  trainingStartDate: string;
  trainingEndDate: string;
  trainingStatus: TrainingStatus;
  seatLimit: number;
  enrolledCount: number;
  availableSeats: number;
  trainerName: string;
  status: EnrollmentStatus;
  notes: string | null;
  enrolledAt: string;
  updatedAt: string;
}

export interface TrainerEnrollmentView {
  id: string;
  trainingId: string;
  trainingTitle: string;
  trainingStartDate: string;
  trainingEndDate: string;
  seatLimit: number;
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  employeeDepartment: string | null;
  status: EnrollmentStatus;
  notes: string | null;
  enrolledAt: string;
  updatedAt: string;
}
