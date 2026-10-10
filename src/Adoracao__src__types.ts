export interface UserProfile {
  uid: string;
  displayName: string;
  fullName?: string;
  email: string;
  photoURL: string;
  phone?: string;
  role: 'admin' | 'regional_coordinator' | 'mission_coordinator' | 'sector_coordinator' | 'user';
  funcao?: string | null;
  area?: 'financeiro' | 'apostolico' | 'formativo' | 'missionario' | null;
  regional?: string | null;
  wopMissionId?: string | null;
  ativo?: boolean;
  missionId?: string;
  status?: 'pending' | 'active';
  engagement?: 'Amigo' | 'Obra' | 'Cal' | 'CV';
  formativeLevel?: 'P1' | 'P2' | 'D1' | 'D2' | 'Temporário' | 'Definitivo';
}

export interface Mission {
  id: string;
  name: string;
  description: string;
  responsibleIds: string[]; // Multiple responsibles
  createdAt: any;
}

export interface Participant {
  uid: string;
  displayName: string;
  fullName?: string;
  photoURL?: string;
  phone: string;
  engagement?: string;
  formativeLevel?: string;
  isWeekly?: boolean; // New field
}

export interface ScheduleSlot {
  id: string;
  name?: string;
  missionId?: string;
  startTime: any; // Firestore Timestamp
  endTime?: any;   // Firestore Timestamp (optional)
  participants: Participant[];
  participantIds?: string[];
  createdAt?: any;
  isMass?: boolean;
  isCancelled?: boolean;
  seriesId?: string; // New field for recurring slots
  type?: 'single' | 'weekly' | 'perpetual'; // New field
}

export interface MissionMember {
  uid: string;
  role: 'member' | 'responsible';
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  type: 'vacant_slot' | 'mission_update' | 'system';
  read: boolean;
  createdAt: any; // Firestore Timestamp
  link?: string;
}

export interface AdorationSeries {
  id: string;
  name: string;
  type: 'weekly' | 'perpetual';
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
  selectedDays?: number[];
  weeklyParticipants?: Participant[];
  active: boolean;
  createdAt: any;
}
