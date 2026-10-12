import { ThemeToggle, GoogleLogin } from './kit';
import React, { useState, useEffect, useRef } from 'react';
import { supabase } from './lib/supabase';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import { toast, Toaster } from 'sonner';
import { UserProfile, Mission, ScheduleSlot, Participant, AppNotification, AdorationSeries } from './types';
import { 
  Calendar, 
  Clock, 
  User as UserIcon, 
  LogOut, 
  Plus, 
  Trash2, 
  ChevronRight, 
  ChevronLeft, 
  Edit,
  Users, 
  Shield, 
  Phone,
  CheckCircle2,
  XCircle,
  Menu,
  X,
  AlertTriangle,
  Database,
  AlertCircle,
  Bell,
  Upload,
  Share2,
  ExternalLink,
  CalendarDays,
  Search,
  Download,
  RefreshCw,
  PlusCircle,
  Lock
} from 'lucide-react';
import { format, addHours, startOfDay, addDays, isSameDay, parseISO, differenceInDays } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from './lib/utils';

function handleSupabaseError(error: any, operationType: string, path: string | null) {
  console.error(`Supabase Error (${operationType}) at ${path}:`, error);
  toast.error(`Erro no banco de dados (${operationType}): ${error.message || 'Erro desconhecido'}`);
}

// Helper to safely show local notifications
const showLocalNotification = (title: string, options?: NotificationOptions) => {
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    if (typeof Notification === 'function') {
      new Notification(title, options);
    } else {
      console.warn('Browser has Notification object but it is not a constructor');
    }
  } catch (e) {
    console.warn('Browser rejected notification constructor:', e);
    // Fallback: we already store notifications in the database/UI, so this is just a local enhancement
  }
};

// Helper to convert various date formats (ISO string, legacy Firestore timestamp object) to JS Date
const toJSDate = (ts: any): Date => {
  if (!ts) return new Date();
  if (ts instanceof Date) return ts;
  if (ts.toDate && typeof ts.toDate === 'function') return ts.toDate();
  if (ts.seconds !== undefined) return new Date(ts.seconds * 1000);
  return new Date(ts);
};

const compressImage = (base64Str: string, maxWidth = 400, maxHeight = 400): Promise<string> => {
  return new Promise((resolve) => {
    const img = document.createElement('img');
    img.crossOrigin = "anonymous";
    img.src = base64Str;
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;

      if (width > height) {
        if (width > maxWidth) {
          height *= maxWidth / width;
          width = maxWidth;
        }
      } else {
        if (height > maxHeight) {
          width *= maxHeight / height;
          height = maxHeight;
        }
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.7));
    };
  });
};

const getGoogleCalendarLink = (slot: ScheduleSlot) => {
  const startTime = toJSDate(slot.startTime);
  const endTime = slot.endTime ? toJSDate(slot.endTime) : addHours(startTime, 1);
  
  const fmt = (d: Date) => d.toISOString().replace(/-|:|\.\d\d\d/g, "");
  const dates = `${fmt(startTime)}/${fmt(endTime)}`;
  
  const details = `Adoração\nParticipantes: ${slot.participants.map(p => p.displayName).join(', ')}`;
  const text = slot.name || 'Adoração';
  
  return `https://www.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(text)}&dates=${dates}&details=${encodeURIComponent(details)}`;
};

const getGoogleData = (u: any) => {
  const gid = u?.identities?.find((i: any) => i.provider === 'google');
  const meta = u?.user_metadata || {};
  const idData = gid?.identity_data || {};
  return {
    hasGoogle: !!gid || u?.app_metadata?.provider === 'google',
    name: String(meta.full_name || meta.name || idData.full_name || idData.name || '').trim(),
    photo: String(meta.avatar_url || meta.picture || idData.avatar_url || idData.picture || '').trim(),
  };
};

const isPlaceholderName = (name?: string | null, email?: string | null): boolean => {
  const n = String(name || '').trim().toLowerCase();
  return !n || n === 'nome' || n === 'usuário' || n === 'usuario' || n === 'novo usuário' || n === String(email || '').split('@')[0].toLowerCase();
};

export default function App() {
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const isSSOInProgress = useRef(false);

  // Synchronously initialize SSO ref on first render
  if (typeof window !== 'undefined' && !isSSOInProgress.current) {
    const hasTokens = () => {
      const searchParams = new URLSearchParams(window.location.search);
      if (searchParams.has('access_token') && searchParams.has('refresh_token')) return true;
      const hash = window.location.hash;
      if (hash) {
        const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
        if (hashParams.has('access_token') && hashParams.has('refresh_token')) return true;
      }
      return false;
    };
    if (hasTokens()) {
      isSSOInProgress.current = true;
    }
  }

  const [missions, setMissions] = useState<Mission[]>([]);
  const [selectedMission, setSelectedMission] = useState<Mission | null>(null);
  const [slots, setSlots] = useState<ScheduleSlot[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [showProfileSetup, setShowProfileSetup] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  const handleResetPassword = async () => {
    if (!email) {
      toast.error('Digite seu email para recuperar a senha.');
      return;
    }
    setIsResettingPassword(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email);
      if (error) throw error;
      toast.success('Email de recuperação enviado! Verifique sua caixa de entrada.');
    } catch (error: any) {
      console.error('Reset error:', error);
      toast.error('Erro ao enviar email de recuperação. Verifique o email digitado.');
    } finally {
      setIsResettingPassword(false);
    }
  };

  // Notification Permission Check
  useEffect(() => {
    if (!supabase) return;
    if ('Notification' in window) {
      setNotificationPermission(Notification.permission);
      // Proactively ask for permission if not yet decided
      if (Notification.permission === 'default') {
        setTimeout(() => {
          requestNotificationPermission();
        }, 3000); // Wait 3 seconds after load
      }
    }
  }, []);

  const requestNotificationPermission = async () => {
    console.log('Requesting notification permission...');
    if (!('Notification' in window) || typeof Notification === 'undefined') {
      toast.error('Seu navegador não suporta notificações.');
      return;
    }
    
    console.log('Current permission:', Notification.permission);
    if (Notification.permission === 'denied') {
      toast.error('Notificações bloqueadas. Ative nas configurações do navegador.');
      return;
    }

    try {
      if (typeof Notification.requestPermission !== 'function') {
        throw new Error('Notification.requestPermission is not a function');
      }
      const permission = await Notification.requestPermission();
      console.log('Permission result:', permission);
      setNotificationPermission(permission);
      if (permission === 'granted') {
        toast.success('Notificações ativadas com sucesso!');
      } else if (permission === 'denied') {
        toast.error('Você bloqueou as notificações.');
      }
    } catch (error) {
      console.error('Error requesting notification permission:', error);
      toast.error('Erro ao solicitar permissão de notificações. Tente abrir o app em uma nova aba se estiver no AI Studio.');
    }
  };

  // Vacant Slot Notification Checker (Global)
  useEffect(() => {
    if (notificationPermission !== 'granted' || !user) return;

    const checkVacantSlots = async () => {
      const now = new Date();
      const sixHoursFromNow = new Date(now.getTime() + 6 * 60 * 60 * 1000);

      try {
        const { data: vacantSlots, error } = await supabase
          .from('adoration_slots')
          .select('*, mission:missions(*)')
          .gt('start_time', now.toISOString())
          .lte('start_time', sixHoursFromNow.toISOString())
          .eq('is_cancelled', false)
          .eq('is_mass', false);

        if (error) throw error;

        const reallyVacant = vacantSlots?.filter(s => (s.participant_ids?.length || 0) === 0) || [];

        if (reallyVacant.length > 0) {
          // Fetch all global admins
          const { data: admins, error: adminError } = await supabase.rpc('ad_admin_uids');
          
          if (adminError) throw adminError;
          const adminIds = ((admins || []) as any[]).map(a => (typeof a === 'string' ? a : a.uid));

          for (const slot of reallyVacant) {
            const mission = slot.mission;
            if (!mission) continue;

            const timeStr = format(new Date(slot.start_time), "HH:mm 'de' EEEE", { locale: ptBR });
            
            // Combine mission responsibles and global admins (unique set)
            const recipients = new Set([...(mission.responsible_ids || []), ...adminIds]);

            for (const recipientId of recipients) {
              const notificationId = `vacant_${slot.id}_${recipientId}`;
              
              // Check if notification already exists
              const { data: existing } = await supabase
                .from('notifications')
                .select('id')
                .eq('id', notificationId)
                .single();

              if (!existing) {
                await supabase.from('notifications').insert({
                  id: notificationId,
                  user_id: recipientId,
                  title: 'Horário Vago!',
                  body: `O horário de ${timeStr} na missão ${mission.name} está sem adoradores.`,
                  type: 'vacant_slot',
                  is_read: false,
                  link: `?missionId=${mission.id}`
                });

                if (user.id === recipientId) {
                  showLocalNotification('Horário Vago!', {
                    body: `O horário de ${timeStr} na missão ${mission.name} está sem adoradores.`,
                    icon: '/pwa-192x192.png'
                  });
                }
              }
            }
          }
        }
      } catch (error) {
        console.error("Error checking vacant slots:", error);
      }
    };

    const interval = setInterval(checkVacantSlots, 60 * 60 * 1000);
    checkVacantSlots();

    return () => clearInterval(interval);
  }, [notificationPermission, user, missions]);

  const [isAdmin, setIsAdmin] = useState(false);
  const isResponsible = isAdmin || (selectedMission?.responsibleIds?.includes(user?.id || '') ?? false);
  const isMember = isAdmin || profile?.missionId === selectedMission?.id || isResponsible;
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword || !confirmPassword) {
      toast.error('Preencha todos os campos de senha');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('As senhas não coincidem');
      return;
    }
    if (newPassword.length < 6) {
      toast.error('A senha deve ter pelo menos 6 caracteres');
      return;
    }

    setIsUpdatingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      toast.success('Senha alterada com sucesso!');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error: any) {
      console.error('Error updating password:', error);
      toast.error('Erro ao alterar senha: ' + error.message);
    } finally {
      setIsUpdatingPassword(false);
    }
  };
  const [selectedParticipant, setSelectedParticipant] = useState<{ participant: Participant, slot: ScheduleSlot } | null>(null);
  const [currentTime, setCurrentTime] = useState(new Date());
  const sidebarRef = useRef<HTMLDivElement>(null);

  // Update current time every minute to keep queries fresh
  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  // Close sidebar on click outside (mobile)
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (isMenuOpen && sidebarRef.current && !sidebarRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isMenuOpen]);
  const [view, setView] = useState<'missions' | 'schedule' | 'admin' | 'members' | 'profile' | 'my-slots' | 'all-adorations' | 'notifications'>('schedule');
  const [selectedAdorationName, setSelectedAdorationName] = useState<string | null>(null);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  // PWA Install Prompt Listener
  useEffect(() => {
    const handler = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const installApp = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };
  const [mySlots, setMySlots] = useState<ScheduleSlot[]>([]);

  // User's Own Adoration Reminder (Today)
  useEffect(() => {
    if (notificationPermission !== 'granted' || !user || mySlots.length === 0) return;

    const checkMyUpcomingSlots = async () => {
      const now = new Date();
      
      const slotsToday = mySlots.filter(slot => {
        const slotTime = slot.startTime.seconds ? new Date(slot.startTime.seconds * 1000) : new Date(slot.startTime as any);
        return isSameDay(slotTime, now) && slotTime >= now && !slot.isCancelled;
      });

      for (const slot of slotsToday) {
        const slotTime = slot.startTime.seconds ? new Date(slot.startTime.seconds * 1000) : new Date(slot.startTime as any);
        const timeStr = format(slotTime, "HH:mm", { locale: ptBR });
        const dateStr = format(slotTime, "yyyy-MM-dd");
        const notificationId = `reminder_${slot.id}_${dateStr}`;

        try {
          const { data: existing } = await supabase
            .from('notifications')
            .select('id')
            .eq('id', notificationId)
            .single();

          if (!existing) {
            await supabase.from('notifications').insert({
              id: notificationId,
              user_id: user.id,
              title: 'Adoração Hoje!',
              body: `Lembrete: Você tem adoração hoje às ${timeStr}.`,
              type: 'system',
              is_read: false,
              link: `?missionId=${(slot as any).missionId}`
            });

            showLocalNotification('Adoração Hoje!', {
              body: `Lembrete: Você tem adoração hoje às ${timeStr}.`,
              icon: '/pwa-192x192.png'
            });
          }
        } catch (error) {
          console.error("Error creating reminder notification:", error);
        }
      }
    };

    checkMyUpcomingSlots();
  }, [notificationPermission, user, mySlots]);
  const [allAdorations, setAllAdorations] = useState<ScheduleSlot[]>([]);
  const [missionMembers, setMissionMembers] = useState<UserProfile[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [vacantSlotsNext6h, setVacantSlotsNext6h] = useState<ScheduleSlot[]>([]);

  // Compute vacant slots in the next 6 hours
  useEffect(() => {
    const now = new Date();
    const sixHoursFromNow = new Date(now.getTime() + 6 * 60 * 60 * 1000);
    
    const vacant = allAdorations.filter(slot => {
      const slotTime = slot.startTime.seconds ? new Date(slot.startTime.seconds * 1000) : new Date(slot.startTime as any);
      return slotTime > now && 
             slotTime <= sixHoursFromNow && 
             (slot.participantIds?.length || 0) === 0 && 
             !slot.isCancelled && 
             !slot.isMass;
    });
    
    setVacantSlotsNext6h(vacant);
  }, [allAdorations]);
  const isExtendingRef = useRef(false);
  const prevMissionIdRef = useRef<string | null>(null);

  const checkVacantSlots = async () => {
    // Already migrated in previous chunk
  };

  const [missionSearch, setMissionSearch] = useState('');
  const [slotSearch, setSlotSearch] = useState('');
  const [searchDay, setSearchDay] = useState('');
  const [searchTime, setSearchTime] = useState('');
  
  // Modal states
  const [isMissionModalOpen, setIsMissionModalOpen] = useState(false);
  const [editingMissionId, setEditingMissionId] = useState<string | null>(null);
  const [isSlotModalOpen, setIsSlotModalOpen] = useState(false);
  const [isGroupEditModalOpen, setIsGroupEditModalOpen] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [isSingleDeleteConfirmOpen, setIsSingleDeleteConfirmOpen] = useState(false);
  const [slotToDelete, setSlotToDelete] = useState<string | null>(null);
  const [groupToDelete, setGroupToDelete] = useState<string | null>(null);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [groupEditName, setGroupEditName] = useState('');
  const [originalGroupName, setOriginalGroupName] = useState('');
  const [groupEditStartDate, setGroupEditStartDate] = useState('');
  const [groupEditStartTime, setGroupEditStartTime] = useState('');
  const [groupEditEndDate, setGroupEditEndDate] = useState('');
  const [groupEditEndTime, setGroupEditEndTime] = useState('');
  const [groupEditIsPerpetual, setGroupEditIsPerpetual] = useState(false);
  const [newMissionData, setNewMissionData] = useState({ name: '', description: '' });
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    if (mySlots.length > 0 && mySlots.filter(s => toJSDate(s.startTime) >= currentTime).length === 0) {
      setShowHistory(true);
    }
  }, [mySlots, currentTime]);
  const [newSlotData, setNewSlotData] = useState({ 
    name: '',
    startDate: format(new Date(), 'yyyy-MM-dd'), 
    startTime: '08:00', 
    endDate: format(new Date(), 'yyyy-MM-dd'),
    endTime: '09:00',
    isMass: false,
    isCancelled: false,
    isWeekly: false,
    isPerpetual: false,
    applyToFuture: false,
    makePerpetual: false,
    selectedDays: [] as number[], // 0-6 (Sun-Sat)
    weeklyParticipants: [] as Participant[]
  });

  const [isRecurringConfirmOpen, setIsRecurringConfirmOpen] = useState(false);
  const [recurringAction, setRecurringAction] = useState<{
    type: 'update' | 'delete' | 'join' | 'leave',
    slot: ScheduleSlot,
    updates?: any,
    userIdToLeave?: string
  } | null>(null);

  useEffect(() => {
    setSelectedAdorationName(null);
    if (selectedMission) {
      autoExtendSeries(selectedMission.id);
    }
  }, [selectedMission]);

  // Auto-select mission for non-admins and handle missionId param
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const missionIdParam = params.get('missionId');
    
    if (missions.length > 0) {
      if (missionIdParam) {
        const mission = missions.find(m => m.id === missionIdParam);
        if (mission) {
          setSelectedMission(mission);
          setView('schedule');
          // Clear param to avoid re-selection on every load
          window.history.replaceState({}, '', window.location.pathname);
          return;
        }
      }
      
      if (!isAdmin && profile?.missionId && !selectedMission) {
        const userMission = missions.find(m => m.id === profile.missionId);
        if (userMission) {
          setSelectedMission(userMission);
          setView('schedule');
        }
      }
    }
  }, [isAdmin, profile, missions, selectedMission]);

  // SSO Integration
  useEffect(() => {
    if (!supabase) return;

    const handleSSO = async () => {
      const getParam = (name: string): string | null => {
        const searchParams = new URLSearchParams(window.location.search);
        let value = searchParams.get(name);
        if (value) return value;

        const hash = window.location.hash;
        if (hash) {
          const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
          value = hashParams.get(name);
          if (value) return value;
        }
        return null;
      };

      const accessToken = getParam('access_token');
      const refreshToken = getParam('refresh_token');

      if (accessToken && refreshToken) {
        setLoading(true);
        try {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken
          });
          
          if (error) {
            console.error('SSO Authentication failed:', error);
            toast.error('Falha na autenticação automática por SSO.');
          } else {
            toast.success('Autenticado via SSO com sucesso!');
          }
        } catch (err: any) {
          console.error('SSO unexpected error:', err);
        } finally {
          // Clear SSO parameters from the URL
          try {
            const url = new URL(window.location.href);
            url.searchParams.delete('access_token');
            url.searchParams.delete('refresh_token');
            
            let hash = url.hash;
            if (hash) {
              const hashCleaned = hash.replace(/^#/, '');
              const hashParams = new URLSearchParams(hashCleaned);
              hashParams.delete('access_token');
              hashParams.delete('refresh_token');
              const newHash = hashParams.toString();
              url.hash = newHash ? `#${newHash}` : '';
            }
            window.history.replaceState({}, '', url.toString());
          } catch (urlErr) {
            console.error('Error clearing URL parameters:', urlErr);
          }
          
          isSSOInProgress.current = false;
          
          // Verify if user is authenticated now, otherwise show normal login
          const { data: { user: currentUser } } = await supabase.auth.getUser();
          if (!currentUser) {
            setLoading(false);
          }
        }
      }
    };

    handleSSO();
  }, []);

  // Auth Listener
  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const supabaseUser = session?.user ?? null;
      setUser(supabaseUser);
      if (!supabaseUser) {
        setProfile(null);
        setIsAdmin(false);
        if (!isSSOInProgress.current) {
          setLoading(false);
        }
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  if (!supabase) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF9F6] p-4 text-center">
        <div className="max-w-md bg-white p-8 rounded-2xl shadow-xl">
          <div className="w-16 h-16 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-6 text-amber-600">
            <AlertTriangle size={32} />
          </div>
          <h1 className="text-2xl font-serif mb-4 text-[#9A6F08]">Configuração do Supabase</h1>
          <p className="text-gray-600 mb-6">
            O Supabase não foi configurado ou as chaves são inválidas. 
            Vá em <strong>Settings &rsaquo; Secrets</strong> e adicione:
          </p>
          <div className="bg-[#FBF6E9] p-6 rounded-2xl text-left space-y-4 mb-8">
            <div>
              <p className="text-[10px] font-bold text-[#9A6F08] uppercase tracking-widest mb-1">Passo 1</p>
              <p className="text-sm font-medium">Crie um projeto em <a href="https://supabase.com" target="_blank" rel="noopener noreferrer" className="underline">supabase.com</a></p>
            </div>
            <div>
              <p className="text-[10px] font-bold text-[#9A6F08] uppercase tracking-widest mb-1">Passo 2</p>
              <p className="text-xs text-gray-500">Adicione as variáveis no AI Studio:</p>
              <ul className="list-disc list-inside text-xs mt-2 space-y-1 font-mono text-[#9A6F08]">
                <li>VITE_SUPABASE_URL</li>
                <li>VITE_SUPABASE_ANON_KEY</li>
              </ul>
            </div>
            <div className="pt-2">
              <p className="text-[10px] font-bold text-[#9A6F08] uppercase tracking-widest mb-1 font-sans">Dica</p>
              <p className="text-[11px] text-amber-800 bg-amber-50 p-2 rounded italic">Use a 'Project URL' e a 'anon public key' encontradas em Settings &rsaquo; API do Supabase.</p>
            </div>
          </div>
          <button 
            onClick={() => window.location.reload()}
            className="w-full bg-[#9A6F08] text-white py-4 rounded-full font-medium hover:bg-[#7F5A05] transition-colors flex items-center justify-center gap-2"
          >
            <RefreshCw size={18} /> Verificar Novamente
          </button>
        </div>
      </div>
    );
  }

  // Profile Listener
  useEffect(() => {
    if (!user || !supabase) return;

    const fetchProfile = async () => {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('uid', user.id)
        .single();

      if (error && error.code !== 'PGRST116') {
        handleSupabaseError(error, 'get', 'users');
        setLoading(false);
        return;
      }

      if (data) {
        // Login Google: preenche SOMENTE o que estiver vazio (nunca sobrescreve nome/foto já definidos)
        try {
          const g = getGoogleData(user);
          if (g.hasGoogle) {
            const patch: Record<string, string> = {};
            if (g.photo && !String(data.photo_url || '').trim()) patch.photo_url = g.photo;
            if (g.name && isPlaceholderName(data.display_name, data.email || user.email)) patch.display_name = g.name;
            if (Object.keys(patch).length) {
              const { error: gErr } = await supabase.from('users').update(patch).eq('uid', user.id);
              if (!gErr) Object.assign(data, patch);
            }
          }
        } catch (e) {
          console.error('Não foi possível preencher o perfil com os dados do Google:', e);
        }
        const userData = {
          ...data,
          missionId: data.mission_id,
          fullName: data.full_name,
          photoURL: data.photo_url,
          displayName: data.display_name
        } as UserProfile;
        setProfile(userData);
        const isAdminUser = userData.role === 'admin';
        setIsAdmin(isAdminUser);
        if (!userData.phone || !userData.fullName || !userData.engagement || (!userData.missionId && !isAdminUser)) {
          setShowProfileSetup(true);
        }
      } else {
        // New user: o banco decide o nível (admin só se o e-mail estiver em adoracao_admin_emails)
        const newProfile: any = {
          uid: user.id,
          display_name: getGoogleData(user).name || user.user_metadata?.full_name || user.email?.split('@')[0] || 'Usuário',
          email: user.email || '',
          photo_url: getGoogleData(user).photo || user.user_metadata?.avatar_url || '',
          status: 'active'
        };

        const { error: insertError } = await supabase.from('users').insert([newProfile]);
        if (insertError) {
          handleSupabaseError(insertError, 'create', 'users');
        } else {
          const { data: created } = await supabase.from('users').select('*').eq('uid', user.id).maybeSingle();
          const row: any = created || { ...newProfile, role: 'user' };
          setProfile({
            ...row,
            missionId: row.mission_id ?? null,
            fullName: row.full_name ?? '',
            phone: row.phone ?? '',
            photoURL: row.photo_url,
            displayName: row.display_name
          } as any);
          setIsAdmin(row.role === 'admin');
          setShowProfileSetup(true);
        }
      }
      setLoading(false);
    };

    fetchProfile();

    // Subscribe to profile changes
    const profileChannel = supabase
      .channel(`profile:${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'users', filter: `uid=eq.${user.id}` }, (payload) => {
        const updatedData = payload.new as any;
        if (updatedData?.role) setIsAdmin(updatedData.role === 'admin');
        setProfile((prev: any) => ({
          ...prev,
          ...updatedData,
          missionId: updatedData.mission_id,
          fullName: updatedData.full_name,
          photoURL: updatedData.photo_url,
          displayName: updatedData.display_name
        }));
      })
      .subscribe();

    return () => {
      supabase.removeChannel(profileChannel);
    };
  }, [user]);
  
  // Notifications Listener
  useEffect(() => {
    if (!user || !supabase) {
      setNotifications([]);
      return;
    }
    
    const fetchNotifications = async () => {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
        
      if (error) {
        console.error("Error fetching notifications:", error);
        return;
      }
      
      const newNotifications = data.map(n => ({
        id: n.id,
        userId: n.user_id,
        title: n.title,
        body: n.body,
        type: n.type,
        read: n.is_read,
        link: n.link,
        createdAt: n.created_at
      } as any));
      
      setNotifications(newNotifications);
    };

    fetchNotifications();
    
    const notificationChannel = supabase
      .channel(`notifications:${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, () => {
        fetchNotifications();
      })
      .subscribe();
    
    return () => {
      supabase.removeChannel(notificationChannel);
    };
  }, [user]);

  // Missions Listener
  useEffect(() => {
    if (!user || !supabase) {
      setMissions([]);
      return;
    }
    
    const fetchMissions = async () => {
      const { data, error } = await supabase
        .from('missions')
        .select('*');
        
      if (error) {
        handleSupabaseError(error, 'list', 'missions');
        return;
      }
      
      setMissions(data.map(m => ({ 
        id: m.id, 
        name: m.name, 
        description: m.description, 
        responsibleIds: m.responsible_ids 
      } as Mission)));
    };

    fetchMissions();

    const missionChannel = supabase
      .channel('missions_all')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'missions' }, () => {
        fetchMissions();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(missionChannel);
    };
  }, [user]);

  const handleShare = async (mission?: Mission) => {
    const targetMission = mission || selectedMission;
    if (!targetMission) return;
    const url = `${window.location.origin}?missionId=${targetMission.id}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Adoração - ${targetMission.name}`,
          text: `Confira a escala de adoração da missão ${targetMission.name}`,
          url: url,
        });
      } catch (error) {
        if ((error as Error).name !== 'AbortError') {
          console.error('Error sharing:', error);
          // Fallback to clipboard if share fails for other reasons
          navigator.clipboard.writeText(url);
          toast.success('Link copiado para a área de transferência!');
        }
      }
    } else {
      navigator.clipboard.writeText(url);
      toast.success('Link copiado para a área de transferência!');
    }
  };

  const addMember = async (missionId: string, email: string) => {
    // In a real app, we'd search for the user by email.
    // Here we'll just add a record to the members subcollection.
    // This is a simplified version.
    toast.info('Funcionalidade de convite por email seria implementada aqui.');
  };

  // My Slots Listener
  useEffect(() => {
    if (!user || !supabase) {
      setMySlots([]);
      return;
    }

    const fetchMySlots = async () => {
      const { data, error } = await supabase
        .from('adoration_slots')
        .select('*')
        .contains('participant_ids', [user.id]);
        
      if (error) {
        handleSupabaseError(error, 'list', 'my_slots');
        return;
      }
      
      const slotsData = data.map(s => ({
        id: s.id,
        missionId: s.mission_id,
        seriesId: s.series_id,
        name: s.name,
        startTime: s.start_time,
        endTime: s.end_time || undefined,
        participants: s.participants || [],
        participantIds: s.participant_ids || [],
        isMass: s.is_mass,
        isCancelled: s.is_cancelled,
        type: s.type
      } as any));
      
      setMySlots(slotsData.sort((a: any, b: any) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()));
    };

    fetchMySlots();

    const slotsChannel = supabase
      .channel(`my_slots_changes`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'adoration_slots' }, () => {
        fetchMySlots();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(slotsChannel);
    };
  }, [user]);

  // All Adorations Listener (Admin only)
  useEffect(() => {
    if (!isAdmin || !user || !supabase) {
      setAllAdorations([]);
      return;
    }

    const fetchAllAdorations = async () => {
      const { data, error } = await supabase
        .from('adoration_slots')
        .select('*')
        .gte('start_time', currentTime.toISOString());
        
      if (error) {
        console.error("Error fetching all adorations:", error);
        return;
      }
      
      const slotsData = data.map(s => ({ 
        id: s.id, 
        missionId: s.mission_id,
        name: s.name,
        startTime: s.start_time,
        endTime: s.end_time || undefined,
        participants: s.participants || [],
        participantIds: s.participant_ids || [],
        isMass: s.is_mass,
        isCancelled: s.is_cancelled,
        type: s.type
      } as any));
      
      setAllAdorations(slotsData.sort((a: any, b: any) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()));
    };

    fetchAllAdorations();
    
    const allSlotsChannel = supabase
      .channel('all_adorations')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'adoration_slots' }, () => {
        fetchAllAdorations();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(allSlotsChannel);
    };
  }, [isAdmin, user]);

  // Slots Listener
  useEffect(() => {
    if (!selectedMission || !user || !supabase) {
      setSlots([]);
      return;
    }

    const thirtyDaysLater = addDays(currentTime, 30);

    const fetchMissionSlots = async () => {
      let queryBuilder = supabase
        .from('adoration_slots')
        .select('*')
        .eq('mission_id', selectedMission.id)
        .lte('start_time', thirtyDaysLater.toISOString())
        .order('start_time', { ascending: true });

      if (!showHistory) {
        queryBuilder = queryBuilder.gte('start_time', currentTime.toISOString());
      }

      const { data, error } = await queryBuilder;
        
      if (error) {
        handleSupabaseError(error, 'list', `missions/${selectedMission.id}/slots`);
        return;
      }
      
      const slotList = data.map(s => ({
        id: s.id,
        missionId: s.mission_id,
        seriesId: s.series_id,
        name: s.name,
        startTime: s.start_time,
        endTime: s.end_time || undefined,
        participants: s.participants || [],
        participantIds: s.participant_ids || [],
        isMass: s.is_mass,
        isCancelled: s.is_cancelled,
        type: s.type
      } as any));
      
      setSlots(slotList);
    };

    fetchMissionSlots();

    const missionSlotsChannel = supabase
      .channel(`slots:${selectedMission.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'adoration_slots', filter: `mission_id=eq.${selectedMission.id}` }, () => {
        fetchMissionSlots();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(missionSlotsChannel);
    };
  }, [selectedMission, showHistory, user]);

  // Fetch all users for admin
  useEffect(() => {
    if (!isAdmin || !supabase) return;
    const fetchUsers = async () => {
      const { data, error } = await supabase.from('users').select('*');
      if (error) {
        handleSupabaseError(error, 'list', 'users');
        return;
      }
      setAllUsers(data.map(u => ({
        uid: u.uid,
        displayName: u.display_name,
        email: u.email,
        photoURL: u.photo_url,
        role: u.role,
        status: u.status,
        missionId: u.mission_id,
        phone: u.phone,
        fullName: u.full_name
      } as UserProfile)));
    };
    fetchUsers();
    
    const usersChannel = supabase.channel('users_all').on('postgres_changes', { event: '*', schema: 'public', table: 'users' }, () => {
      fetchUsers();
    }).subscribe();
    
    return () => { supabase.removeChannel(usersChannel); };
  }, [isAdmin]);

  // Fetch mission members
  useEffect(() => {
    if (!selectedMission || !user || !supabase) return;
    
    // A visibilidade é decidida no banco (RPC ad_mission_members): admin, membro da missão,
    // responsável ou quem participa de escalas dessa missão.

    const fetchMembers = async () => {
      const { data, error } = await supabase.rpc('ad_mission_members', { p_mission_id: selectedMission.id });
      if (error) {
        handleSupabaseError(error, 'list', `ad_mission_members?missionId=${selectedMission.id}`);
        return;
      }
      setMissionMembers((data || []).map((u: any) => ({
        uid: u.uid,
        displayName: u.display_name,
        fullName: u.full_name,
        email: u.email,
        phone: u.phone,
        photoURL: u.photo_url,
        role: u.role,
        status: u.status,
        missionId: u.mission_id
      } as UserProfile)));
    };
    fetchMembers();
    // O realtime não entrega linhas de outros usuários sob RLS; atualiza por intervalo.
    const membersPoll = setInterval(fetchMembers, 60000);
    
    const membersChannel = supabase.channel(`members:${selectedMission.id}`).on('postgres_changes', { event: '*', schema: 'public', table: 'users', filter: `mission_id=eq.${selectedMission.id}` }, () => {
      fetchMembers();
    }).subscribe();
    
    return () => { clearInterval(membersPoll); supabase.removeChannel(membersChannel); };
  }, [selectedMission, user, isAdmin, profile?.missionId]);

  // Auto-select mission for users when profile changes
  useEffect(() => {
    if (profile?.missionId && missions.length > 0) {
      if (profile.missionId !== prevMissionIdRef.current) {
        const mission = missions.find(m => m.id === profile.missionId);
        if (mission) {
          setSelectedMission(mission);
          if (!view || view === 'missions' || view === 'profile') {
            setView('schedule');
          }
          if (prevMissionIdRef.current !== null) {
            toast.info(`Missão alterada para: ${mission.name}`);
          }
        }
        prevMissionIdRef.current = profile.missionId;
      }
    }
  }, [profile?.missionId, missions]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoggingIn || !email || !password) return;
    setIsLoggingIn(true);
    try {
      if (isSignUp) {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        toast.success('Conta criada com sucesso! Verifique seu email para confirmar.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        toast.success('Bem-vindo de volta!');
      }
    } catch (error: any) {
      console.error('Auth error:', error);
      if (error.message?.includes('Invalid login credentials')) {
        toast.error('Email ou senha incorretos.');
      } else if (error.message?.includes('User already registered')) {
        toast.error('Este email já está em uso. Trocamos para a tela de Login para você entrar.');
        setIsSignUp(false);
      } else if (error.message?.includes('Invalid API key') || error.message?.includes('Invalid URL')) {
        toast.error('Chave de API do Supabase inválida. Verifique em Configurações -> Secrets se VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY estão corretas.');
      } else {
        toast.error(`Erro na autenticação: ${error.message || 'Houve um erro desconhecido.'}`);
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
      setSelectedMission(null);
      setView('missions');
      toast.success('Sessão encerrada.');
    } catch (error: any) {
      console.error('Logout error:', error);
      toast.error('Erro ao sair.');
    }
  };

  const updateProfile = async (data: Partial<UserProfile>) => {
    if (!user) return;
    try {
      const updates: any = {
        display_name: data.displayName,
        full_name: data.fullName,
        phone: data.phone,
        engagement: data.engagement,
        formative_level: data.formativeLevel,
        mission_id: data.missionId,
        photo_url: data.photoURL,
        role: data.role,
        status: data.status
      };
      
      // Remove undefined keys
      Object.keys(updates).forEach(key => updates[key] === undefined && delete updates[key]);

      const { error } = await supabase
        .from('users')
        .upsert({ uid: user.id, ...updates });

      if (error) throw error;
      
      setProfile(prev => {
        if (prev) return { ...prev, ...data };
        return {
          uid: user.id,
          email: user.email || '',
          role: 'user',
          status: 'pending',
          ...data
        } as UserProfile;
      });
      setShowProfileSetup(false);
      toast.success('Perfil atualizado com sucesso!');
    } catch (error) {
      handleSupabaseError(error, 'update', `users/${user.id}`);
    }
  };

  const toggleSlotStatus = async (slotId: string, updates: Partial<ScheduleSlot>, missionId?: string, applyToFuture: boolean = false) => {
    const targetMissionId = missionId || selectedMission?.id;
    if (!targetMissionId || !supabase) return;
    try {
      const slot = slots.find(s => s.id === slotId);
      if (!slot) return;

      if (applyToFuture && slot.seriesId) {
        const slotDate = toJSDate(slot.startTime);
        const slotDay = slotDate.getDay();
        const slotTime = format(slotDate, 'HH:mm');

        const futureSlots = slots.filter(s => {
          if (s.seriesId !== slot.seriesId) return false;
          const sDate = toJSDate(s.startTime);
          if (sDate < slotDate) return false;
          
          if (slot.type === 'weekly') {
            return sDate.getDay() === slotDay && format(sDate, 'HH:mm') === slotTime;
          }
          
          return true;
        });
        
        const updatesToApply = futureSlots.map(fs => ({
          id: fs.id,
          mission_id: targetMissionId,
          start_time: toJSDate(fs.startTime).toISOString(),
          is_mass: updates.isMass !== undefined ? updates.isMass : fs.isMass,
          is_cancelled: updates.isCancelled !== undefined ? updates.isCancelled : fs.isCancelled
        }));

        const { error } = await supabase.from('adoration_slots').upsert(updatesToApply);
        if (error) throw error;
        toast.success('Todos os horários futuros atualizados!');
      } else {
        const updateData: any = {};
        if (updates.isMass !== undefined) updateData.is_mass = updates.isMass;
        if (updates.isCancelled !== undefined) updateData.is_cancelled = updates.isCancelled;

        const { error } = await supabase.from('adoration_slots').update(updateData).eq('id', slotId);
        if (error) throw error;
        toast.success('Status atualizado com sucesso!');
      }
    } catch (error) {
      handleSupabaseError(error, 'update', `slots/${slotId}`);
    }
  };

  const deleteSlot = async (slotId: string) => {
    if (!selectedMission) return;
    const slot = slots.find(s => s.id === slotId);
    if (slot?.seriesId) {
      setRecurringAction({ type: 'delete', slot });
      setIsRecurringConfirmOpen(true);
    } else {
      setSlotToDelete(slotId);
      setIsSingleDeleteConfirmOpen(true);
    }
  };

  const confirmDeleteSlot = async () => {
    if (!selectedMission || !slotToDelete || !supabase) return;
    try {
      const { error } = await supabase.from('adoration_slots').delete().eq('id', slotToDelete);
      if (error) throw error;
      toast.success('Horário removido com sucesso!');
      setIsSingleDeleteConfirmOpen(false);
      setSlotToDelete(null);
    } catch (error) {
      handleSupabaseError(error, 'delete', `slots/${slotToDelete}`);
    }
  };

  const joinSlot = async (slot: ScheduleSlot, missionId?: string, applyToFuture: boolean = false) => {
    const targetMissionId = missionId || selectedMission?.id;
    if (!user || !profile || !targetMissionId || !supabase) return;
    if (slot.isCancelled || slot.isMass) return;
    
    const participant: Participant = {
      uid: user.id,
      displayName: profile.displayName,
      fullName: profile.fullName || profile.displayName,
      phone: profile.phone || '',
      engagement: profile.engagement,
      formativeLevel: profile.formativeLevel,
      isWeekly: applyToFuture && slot.type === 'weekly'
    };

    try {
      if (applyToFuture && slot.seriesId && slot.type === 'weekly') {
        const slotDate = toJSDate(slot.startTime);
        const slotDay = slotDate.getDay();
        const slotTime = format(slotDate, 'HH:mm');
        
        const futureSlots = slots.filter(s => {
          if (s.seriesId !== slot.seriesId) return false;
          if (toJSDate(s.startTime) < slotDate) return false;
          
          const sDate = toJSDate(s.startTime);
          return sDate.getDay() === slotDay && format(sDate, 'HH:mm') === slotTime;
        });

        const updates = futureSlots.map(fs => {
          const participants = [...(fs.participants || [])];
          const participantIds = [...(fs.participantIds || [])];
          
          if (!participantIds.includes(user.id)) {
            participants.push(participant);
            participantIds.push(user.id);
          }

          return {
            id: fs.id,
            mission_id: targetMissionId,
            start_time: toJSDate(fs.startTime).toISOString(),
            participants,
            participant_ids: participantIds
          };
        });

        const { error } = await supabase.from('adoration_slots').upsert(updates);
        if (error) throw error;
        toast.success('Você entrou em todos os horários futuros desta série semanal!');
      } else {
        const participants = [...(slot.participants || [])];
        const participantIds = [...(slot.participantIds || [])];
        
        if (!participantIds.includes(user.id)) {
          participants.push(participant);
          participantIds.push(user.id);
        }

        const { error } = await supabase
          .from('adoration_slots')
          .update({ participants, participant_ids: participantIds })
          .eq('id', slot.id);
          
        if (error) throw error;
        toast.success('Você entrou neste horário!');
      }
    } catch (error) {
      handleSupabaseError(error, 'update', `slots/${slot.id}`);
    }
  };

  const leaveSlot = async (slot: ScheduleSlot, missionId?: string, applyToFuture: boolean = false, userIdToLeave?: string) => {
    const targetMissionId = missionId || selectedMission?.id;
    if (!user || !profile || !targetMissionId || !supabase) return;
    
    const uidToRemove = userIdToLeave || user.id;
    const participant = slot.participants.find(p => p.uid === uidToRemove);
    if (!participant) return;

    // Check permissions if removing someone else
    if (userIdToLeave && userIdToLeave !== user.id) {
      const mission = missions.find(m => m.id === targetMissionId);
      const isResponsibleForThisMission = mission?.responsibleIds?.includes(user.id);
      if (!isAdmin && !isResponsibleForThisMission) {
        toast.error('Você não tem permissão para remover outros participantes.');
        return;
      }
    }

    try {
      if (applyToFuture && slot.seriesId && slot.type === 'weekly') {
        const slotDate = toJSDate(slot.startTime);
        const slotDay = slotDate.getDay();
        const slotTime = format(slotDate, 'HH:mm');
        
        const futureSlots = slots.filter(s => {
          if (s.seriesId !== slot.seriesId) return false;
          if (toJSDate(s.startTime) < slotDate) return false;
          
          const sDate = toJSDate(s.startTime);
          return sDate.getDay() === slotDay && format(sDate, 'HH:mm') === slotTime;
        });

        const updates = futureSlots.map(fs => {
          const participants = (fs.participants || []).filter(p => p.uid !== uidToRemove);
          const participantIds = (fs.participantIds || []).filter(id => id !== uidToRemove);

          return {
            id: fs.id,
            mission_id: targetMissionId,
            start_time: toJSDate(fs.startTime).toISOString(),
            participants,
            participant_ids: participantIds
          };
        });

        const { error } = await supabase.from('adoration_slots').upsert(updates);
        if (error) throw error;
        toast.success(userIdToLeave ? 'Participante removido de todos os horários futuros.' : 'Você saiu de todos os horários futuros desta série semanal.');
      } else {
        const participants = (slot.participants || []).filter(p => p.uid !== uidToRemove);
        const participantIds = (slot.participantIds || []).filter(id => id !== uidToRemove);

        const { error } = await supabase
          .from('adoration_slots')
          .update({ participants, participant_ids: participantIds })
          .eq('id', slot.id);
          
        if (error) throw error;
        toast.success(userIdToLeave ? 'Participante removido deste horário.' : 'Você saiu deste horário.');
      }
    } catch (error) {
      handleSupabaseError(error, 'update', `slots/${slot.id}`);
    }
  };

  const createMission = async (name: string, description: string) => {
    if (!user || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const id = name.toLowerCase().replace(/\s+/g, '-');
      const { error } = await supabase.from('missions').upsert({
        id,
        name,
        description,
        responsible_ids: [user.id]
      });
      if (error) throw error;
      toast.success('Missão criada com sucesso!');
    } catch (error) {
      handleSupabaseError(error, 'create', 'missions');
    } finally {
      setIsSubmitting(false);
    }
  };

  const deleteMission = async (missionId: string) => {
    if (!isAdmin) return;
    try {
      const { error } = await supabase.from('missions').delete().eq('id', missionId);
      if (error) throw error;
      toast.success('Missão excluída com sucesso!');
    } catch (error) {
      handleSupabaseError(error, 'delete', `missions/${missionId}`);
    }
  };

  const updateMission = async (missionId: string, name: string, description: string) => {
    try {
      const { error } = await supabase.from('missions').update({ name, description }).eq('id', missionId);
      if (error) throw error;
      toast.success('Missão atualizada com sucesso!');
    } catch (error) {
      handleSupabaseError(error, 'update', `missions/${missionId}`);
    }
  };

  const markNotificationAsRead = async (id: string) => {
    if (!user) return;
    try {
      await supabase.from('notifications').update({ is_read: true }).eq('id', id);
    } catch (error) {
      console.error("Error marking notification as read:", error);
    }
  };

  const deleteNotification = async (id: string) => {
    if (!user) return;
    try {
      await supabase.from('notifications').delete().eq('id', id);
      toast.success('Notificação removida.');
    } catch (error) {
      console.error("Error deleting notification:", error);
    }
  };

  const updateSlotGroup = async (
    missionId: string, 
    oldName: string, 
    newName: string,
    startDate: string,
    startTime: string,
    endDate: string,
    endTime: string,
    isPerpetual: boolean
  ) => {
    if (!supabase) return;
    try {
      const slotsToUpdate = slots.filter(s => (s.name || 'Adoração Sem Nome') === oldName);
      if (slotsToUpdate.length === 0) return;

      const firstSlot = slotsToUpdate[0];
      const firstSlotTimeStr = format(toJSDate(firstSlot.startTime), 'HH:mm');
      const allSameTime = slotsToUpdate.every(s => format(toJSDate(s.startTime), 'HH:mm') === firstSlotTimeStr);
      const isPerpetualLike = slotsToUpdate.length > 1 && !allSameTime;

      // If it's a perpetual-like group (different times), we ONLY update the name
      if (isPerpetualLike) {
        const updates = slotsToUpdate.map(slot => ({
          id: slot.id,
          mission_id: missionId,
          name: newName
        }));
        
        const { error } = await supabase.from('adoration_slots').upsert(updates);
        if (error) throw error;
        toast.success('Nome da adoração atualizado em toda a escala!');
        return;
      }

      // Otherwise, handle single or weekly (same time) updates
      const [sh, sm] = startTime.split(':').map(Number);
      const [eh, em] = endTime.split(':').map(Number);

      const updates = slotsToUpdate.map(slot => {
        // Determine start and end for THIS slot
        const start = slotsToUpdate.length === 1 
          ? parseISO(`${startDate}T${startTime}`)
          : (() => {
              const s = toJSDate(slot.startTime);
              s.setHours(sh, sm, 0, 0);
              return s;
            })();
            
        const end = isPerpetual ? null : (() => {
          if (slotsToUpdate.length === 1) {
            return parseISO(`${endDate}T${endTime}`);
          } else {
            const e = new Date(start);
            e.setHours(eh, em, 0, 0);
            if (eh < sh || (eh === sh && em < sm)) {
              e.setDate(e.getDate() + 1);
            }
            return e;
          }
        })();

        return {
          id: slot.id,
          mission_id: missionId,
          name: newName,
          start_time: start.toISOString(),
          end_time: end ? end.toISOString() : null
        };
      });

      const { error } = await supabase.from('adoration_slots').upsert(updates);
      if (error) throw error;
      toast.success('Adoração atualizada com sucesso!');
    } catch (error) {
      handleSupabaseError(error, 'update', `slots/group`);
    }
  };

  const deleteSlotGroup = async (missionId: string, groupName: string) => {
    if (!supabase) return;
    try {
      const slotsToDelete = slots.filter(s => (s.name || 'Adoração Sem Nome') === groupName);
      const ids = slotsToDelete.map(s => s.id);
      
      if (ids.length === 0) return;

      const { error } = await supabase.from('adoration_slots').delete().in('id', ids);
      if (error) throw error;

      toast.success('Adoração excluída com sucesso!');
    } catch (error) {
      handleSupabaseError(error, 'delete', `slots/group`);
    }
  };

  const nominateResponsible = async (missionId: string, userId: string) => {
    try {
      const mission = missions.find(m => m.id === missionId);
      const responsibleIds = [...(mission?.responsibleIds || []), userId];
      
      const { error } = await supabase
        .from('missions')
        .update({ responsible_ids: responsibleIds })
        .eq('id', missionId);
        
      if (error) throw error;
      toast.success('Responsável nomeado com sucesso!');
    } catch (error) {
      handleSupabaseError(error, 'update', `missions/${missionId}`);
    }
  };

  const removeResponsible = async (missionId: string, userId: string) => {
    try {
      const mission = missions.find(m => m.id === missionId);
      const responsibleIds = (mission?.responsibleIds || []).filter(id => id !== userId);
      
      const { error } = await supabase
        .from('missions')
        .update({ responsible_ids: responsibleIds })
        .eq('id', missionId);
        
      if (error) throw error;
      toast.success('Responsável removido com sucesso!');
    } catch (error) {
      handleSupabaseError(error, 'update', `missions/${missionId}`);
    }
  };

  const selectMission = async (missionId: string) => {
    if (!user || !supabase) return;
    // Tabela real é users (chave uid); a antiga 'profiles' não existe.
    const { data, error } = await supabase
      .from('users')
      .update({ mission_id: missionId, status: 'active' })
      .eq('uid', user.id)
      .select('uid');
    if (error || !data || data.length === 0) {
      console.error("Error setting mission:", error);
      toast.error('Não foi possível definir a missão.');
      return;
    }
    setProfile(prev => prev ? { ...prev, missionId, status: 'active' } : { uid: user.id, email: user.email || '', role: 'user', missionId, status: 'active' } as UserProfile);
  };

  const approveMember = async (userId: string) => {
    if (!supabase) return;
    try {
      // Tabela real é users (chave uid). As policies só deixam o admin alterar a linha de outra pessoa;
      // .select() permite detectar quando nenhuma linha foi atualizada (sem erro do banco).
      const { data, error } = await supabase
        .from('users')
        .update({ status: 'active' })
        .eq('uid', userId)
        .select('uid');
      if (error) throw error;
      if (!data || data.length === 0) {
        toast.error('Sem permissão para acolher este membro. Peça a um administrador.');
        return;
      }
      setMissionMembers(prev => prev.map(m => (m.uid === userId ? { ...m, status: 'active' } : m)));
      toast.success('Membro acolhido!');
    } catch (error) {
      console.error('Error approving member:', error);
      toast.error('Não foi possível acolher o membro.');
    }
  };

  const createSlot = async (missionId: string, name: string, start: Date, end: Date | null, isMass: boolean = false, isCancelled: boolean = false) => {
    if (!supabase) return;
    try {
      if (!end) {
        // Perpetual or single slot with no end
        const exists = slots.some(s => toJSDate(s.startTime).getTime() === start.getTime());
        if (exists) {
          toast.error('Já existe um horário neste dia e hora!');
          return;
        }
        
        const { error } = await supabase.from('adoration_slots').insert({
          id: Math.random().toString(36).substring(7),
          mission_id: missionId,
          name,
          start_time: start.toISOString(),
          end_time: null,
          participants: [],
          participant_ids: [],
          is_mass: isMass,
          is_cancelled: isCancelled,
          type: 'single'
        });
        
        if (error) throw error;
        toast.success('Adoração adicionada com sucesso!');
        return;
      }

      const newSlots = [];
      let current = new Date(start);
      
      while (current < end) {
        const slotStart = new Date(current);
        
        // Check if slot already exists at this time
        const exists = slots.some(s => toJSDate(s.startTime).getTime() === slotStart.getTime());
        if (exists) {
          current = addHours(current, 1);
          continue;
        }

        const slotEnd = addHours(slotStart, 1);
        const actualEnd = slotEnd > end ? end : slotEnd;

        newSlots.push({
          id: Math.random().toString(36).substring(7),
          mission_id: missionId,
          name,
          start_time: slotStart.toISOString(),
          end_time: actualEnd.toISOString(),
          participants: [],
          participant_ids: [],
          is_mass: isMass,
          is_cancelled: isCancelled,
          type: 'single'
        });
        
        current = addHours(current, 1);
      }
      
      if (newSlots.length > 0) {
        const { error } = await supabase.from('adoration_slots').insert(newSlots);
        if (error) throw error;
      }
      
      toast.success('Horários criados com sucesso!');
    } catch (error) {
      handleSupabaseError(error, 'insert', `slots`);
    }
  };

  const createPerpetualSlots = async (missionId: string, name: string, startDateStr: string, startTimeStr: string) => {
    if (!supabase) return;
    setLoading(true);
    try {
      const start = new Date(`${startDateStr}T${startTimeStr}`);
      const daysToCreate = 30;
      const seriesId = Math.random().toString(36).substring(7);
      
      // Save series config
      const { error: seriesError } = await supabase.from('adoration_series').insert({
        id: seriesId,
        mission_id: missionId,
        name,
        type: 'perpetual',
        start_time: startTimeStr,
        end_time: '23:59', // Perpetual is 24h
        active: true
      });
      if (seriesError) throw seriesError;

      const newSlots = [];
      for (let i = 0; i < daysToCreate * 24; i++) {
        const slotStart = addHours(start, i);
        const slotEnd = addHours(slotStart, 1);
        
        newSlots.push({
          id: Math.random().toString(36).substring(7),
          mission_id: missionId,
          series_id: seriesId,
          name,
          start_time: slotStart.toISOString(),
          end_time: slotEnd.toISOString(),
          participants: [],
          participant_ids: [],
          is_mass: false,
          is_cancelled: false,
          type: 'perpetual'
        });
      }
      
      const { error: slotsError } = await supabase.from('adoration_slots').insert(newSlots);
      if (slotsError) throw slotsError;
      
      autoExtendSeries(missionId);
      toast.success('Adoração perpétua criada para os próximos 30 dias!');
    } catch (error) {
      handleSupabaseError(error, 'insert', `slots`);
    } finally {
      setLoading(false);
    }
  };

  const createWeeklySlots = async (missionId: string, name: string, startTimeStr: string, endTimeStr: string, selectedDays: number[], weeklyParticipants: Participant[], startDate?: Date) => {
    if (!supabase) return;
    setLoading(true);
    try {
      const seriesId = Math.random().toString(36).substring(7);
      const totalWeeks = 12; // Create for 3 months

      // Save series config
      const { error: seriesError } = await supabase.from('adoration_series').insert({
        id: seriesId,
        mission_id: missionId,
        name,
        type: 'weekly',
        start_time: startTimeStr,
        end_time: endTimeStr,
        selected_days: selectedDays,
        weekly_participants: weeklyParticipants,
        active: true
      });
      if (seriesError) throw seriesError;

      const newSlots = [];
      const baseDate = startDate || new Date();
      
      for (let w = 0; w < totalWeeks; w++) {
        for (const day of selectedDays) {
          // Find the next occurrence of this day
          const date = addDays(startOfDay(baseDate), w * 7);
          const currentDay = date.getDay();
          const diff = (day - currentDay + 7) % 7;
          const targetDate = addDays(date, diff);
          
          const startBase = new Date(`${format(targetDate, 'yyyy-MM-dd')}T${startTimeStr}`);
          const endBase = new Date(`${format(targetDate, 'yyyy-MM-dd')}T${endTimeStr}`);
          
          let currentHour = startBase;
          while (currentHour < endBase) {
            const nextHour = addHours(currentHour, 1);
            const slotEnd = nextHour > endBase ? endBase : nextHour;

            newSlots.push({
              id: Math.random().toString(36).substring(7),
              mission_id: missionId,
              series_id: seriesId,
              name,
              start_time: currentHour.toISOString(),
              end_time: slotEnd.toISOString(),
              participants: weeklyParticipants.map(p => ({ ...p, isWeekly: true })),
              participant_ids: weeklyParticipants.map(p => p.uid),
              is_mass: false,
              is_cancelled: false,
              type: 'weekly'
            });

            currentHour = nextHour;
          }
        }
      }
      
      const { error: slotsError } = await supabase.from('adoration_slots').insert(newSlots);
      if (slotsError) throw slotsError;

      autoExtendSeries(missionId);
      toast.success('Escala semanal criada com sucesso!');
    } catch (error) {
      console.error("Error creating weekly slots:", error);
      toast.error('Erro ao criar escala semanal.');
    } finally {
      setLoading(false);
    }
  };

  const autoExtendSeries = async (missionId: string) => {
    if (!missionId || !user || !supabase) return;
    
    if (isExtendingRef.current) return;
    
    isExtendingRef.current = true;
    try {
      const { data: allSeries, error: seriesError } = await supabase
        .from('adoration_series')
        .select('*')
        .eq('mission_id', missionId)
        .eq('active', true);
      
      if (seriesError) throw seriesError;
      if (!allSeries || allSeries.length === 0) return;
      
      const now = new Date();
      const targetDate = addDays(now, 30);
      
      for (const series of allSeries) {
        try {
          // Find the latest slot for this series
          const { data: latestSlot, error: slotError } = await supabase
            .from('adoration_slots')
            .select('start_time')
            .eq('series_id', series.id)
            .order('start_time', { ascending: false })
            .limit(1)
            .single();
          
          let latestDate = series.created_at ? new Date(series.created_at) : now;
          if (latestSlot) {
            latestDate = new Date(latestSlot.start_time);
          }
          
          if (latestDate < targetDate) {
            const newSlots = [];
            
            if (series.type === 'perpetual') {
              const startDate = addHours(latestDate, 1);
              const hoursToCreate = Math.ceil((targetDate.getTime() - startDate.getTime()) / (1000 * 60 * 60));
              
              if (hoursToCreate <= 0) continue;

              for (let i = 0; i < hoursToCreate; i++) {
                const slotStart = addHours(startDate, i);
                const slotEnd = addHours(slotStart, 1);
                
                newSlots.push({
                  id: Math.random().toString(36).substring(7),
                  mission_id: missionId,
                  series_id: series.id,
                  name: series.name,
                  start_time: slotStart.toISOString(),
                  end_time: slotEnd.toISOString(),
                  participants: [],
                  participant_ids: [],
                  is_mass: false,
                  is_cancelled: false,
                  type: 'perpetual'
                });
              }
            } else if (series.type === 'weekly' && series.selected_days && series.start_time && series.end_time) {
              const startDate = addDays(startOfDay(latestDate), 1);
              const daysToCreate = Math.ceil((targetDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
              
              if (daysToCreate <= 0) continue;

              for (let d = 0; d < daysToCreate; d++) {
                const currentDate = addDays(startDate, d);
                const dayOfWeek = currentDate.getDay();
                
                if (series.selected_days.includes(dayOfWeek)) {
                  const startBase = new Date(`${format(currentDate, 'yyyy-MM-dd')}T${series.start_time}`);
                  const endBase = new Date(`${format(currentDate, 'yyyy-MM-dd')}T${series.end_time}`);
                  
                  let currentHour = startBase;
                  while (currentHour < endBase) {
                    const nextHour = addHours(currentHour, 1);
                    const slotEnd = nextHour > endBase ? endBase : nextHour;

                    newSlots.push({
                      id: Math.random().toString(36).substring(7),
                      mission_id: missionId,
                      series_id: series.id,
                      name: series.name,
                      start_time: currentHour.toISOString(),
                      end_time: slotEnd.toISOString(),
                      participants: (series.weekly_participants || []).map((p: any) => ({ ...p, isWeekly: true })),
                      participant_ids: (series.weekly_participants || []).map((p: any) => p.uid),
                      is_mass: false,
                      is_cancelled: false,
                      type: 'weekly'
                    });

                    currentHour = nextHour;
                  }
                }
              }
            }
            
            if (newSlots.length > 0) {
              const { error: insertError } = await supabase.from('adoration_slots').insert(newSlots);
              if (insertError) throw insertError;
              console.log(`Auto-extended series ${series.name} (${series.id}) with ${newSlots.length} new slots.`);
            }
          }
        } catch (seriesError) {
          console.error(`Error extending series ${series.id}:`, seriesError);
        }
      }
    } catch (error) {
      console.error("Error auto-extending series:", error);
    } finally {
      isExtendingRef.current = false;
    }
  };

  const updateSlot = async (missionId: string, slotId: string, updates: Partial<ScheduleSlot>, applyToFuture: boolean = false, makePerpetual: boolean = false) => {
    if (!supabase) return;
    try {
      const slot = slots.find(s => s.id === slotId);
      if (!slot) return;

      if (makePerpetual) {
        const start = toJSDate(slot.startTime);
        const name = updates.name || slot.name;
        const daysToCreate = 30;
        const seriesId = Math.random().toString(36).substring(7);
        
        // Save series config
        const { error: seriesError } = await supabase.from('adoration_series').insert({
          id: seriesId,
          mission_id: missionId,
          name,
          type: 'perpetual',
          start_time: format(start, 'HH:mm'),
          end_time: '23:59',
          active: true
        });
        if (seriesError) throw seriesError;

        // Create initial slots
        const newSlots = [];
        for (let i = 0; i < daysToCreate * 24; i++) {
          const slotStart = addHours(start, i);
          const slotEnd = addHours(slotStart, 1);
          
          newSlots.push({
            id: i === 0 ? slotId : Math.random().toString(36).substring(7),
            mission_id: missionId,
            series_id: seriesId,
            name,
            start_time: slotStart.toISOString(),
            end_time: slotEnd.toISOString(),
            participants: i === 0 ? (slot.participants || []) : [],
            participant_ids: i === 0 ? (slot.participantIds || []) : [],
            is_mass: false,
            is_cancelled: false,
            type: 'perpetual'
          });
        }

        const { error: slotsError } = await supabase.from('adoration_slots').upsert(newSlots);
        if (slotsError) throw slotsError;

        autoExtendSeries(missionId);
        toast.success('Adoração tornada perpétua com sucesso!');
        return;
      }

      if (applyToFuture) {
        const slotDate = toJSDate(slot.startTime);
        const slotDay = slotDate.getDay();
        const slotTime = format(slotDate, 'HH:mm');

        const futureSlots = slots.filter(s => {
          if (slot.seriesId) {
            if (s.seriesId !== slot.seriesId) return false;
          } else {
            if (s.name !== slot.name) return false;
          }
          
          const sDate = toJSDate(s.startTime);
          if (sDate < slotDate) return false;
          
          if (slot.type === 'weekly') {
            return sDate.getDay() === slotDay && format(sDate, 'HH:mm') === slotTime;
          }
          
          return true;
        });
        
        const updatesToApply = futureSlots.map(fs => {
          const fsDate = toJSDate(fs.startTime);
          let finalStartTime = fsDate.toISOString();
          let finalEndTime = fs.endTime ? toJSDate(fs.endTime).toISOString() : undefined;

          if (updates.startTime && updates.endTime) {
            const newStart = toJSDate(updates.startTime);
            const newEnd = toJSDate(updates.endTime);
            const duration = newEnd.getTime() - newStart.getTime();
            
            const updatedStart = new Date(fsDate);
            updatedStart.setHours(newStart.getHours(), newStart.getMinutes(), 0, 0);
            
            const updatedEnd = new Date(updatedStart.getTime() + duration);
            
            finalStartTime = updatedStart.toISOString();
            finalEndTime = updatedEnd.toISOString();
          }

          return {
            id: fs.id,
            mission_id: missionId,
            name: updates.name ?? fs.name,
            start_time: finalStartTime,
            end_time: finalEndTime,
            is_mass: updates.isMass ?? fs.isMass,
            is_cancelled: updates.isCancelled ?? fs.isCancelled,
            type: updates.type ?? fs.type,
            series_id: updates.seriesId ?? fs.seriesId
          };
        });

        const { error } = await supabase.from('adoration_slots').upsert(updatesToApply);
        if (error) throw error;
        toast.success(`Atualizados ${futureSlots.length} horários futuros!`);
      } else {
        const updateData: any = {};
        if (updates.name !== undefined) updateData.name = updates.name;
        if (updates.startTime !== undefined) updateData.start_time = toJSDate(updates.startTime).toISOString();
        if (updates.endTime !== undefined) updateData.end_time = toJSDate(updates.endTime).toISOString();
        if (updates.isMass !== undefined) updateData.is_mass = updates.isMass;
        if (updates.isCancelled !== undefined) updateData.is_cancelled = updates.isCancelled;
        if (updates.type !== undefined) updateData.type = updates.type;
        if (updates.seriesId !== undefined) updateData.series_id = updates.seriesId;

        const { error } = await supabase.from('adoration_slots').update(updateData).eq('id', slotId);
        if (error) throw error;
        toast.success('Horário atualizado com sucesso!');
      }
    } catch (error) {
      handleSupabaseError(error, 'update', `slots/${slotId}`);
    }
  };

  const deduplicateSlots = async (missionId: string) => {
    if (!supabase) return;
    setLoading(true);
    try {
      const seen = new Map<number, ScheduleSlot>();
      const toDelete: string[] = [];
      const toUpdate: {id: string, start_time: string, participants: any[], participant_ids: string[]}[] = [];
      
      // Sort by createdAt to process oldest first
      const sorted = [...slots].sort((a, b) => {
        const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
        const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
        return timeA - timeB;
      });

      sorted.forEach(slot => {
        const time = toJSDate(slot.startTime).getTime();
        if (seen.has(time)) {
          const original = seen.get(time)!;
          let changed = false;
          // Merge participants if they are not already there
          const participants = [...(original.participants || [])];
          const participantIds = [...(original.participantIds || [])];

          (slot.participants || []).forEach(p => {
            if (!participantIds.includes(p.uid)) {
              participants.push(p);
              participantIds.push(p.uid);
              changed = true;
            }
          });

          if (changed) {
            original.participants = participants;
            original.participantIds = participantIds;

            const updateIdx = toUpdate.findIndex(u => u.id === original.id);
            if (updateIdx > -1) {
              toUpdate[updateIdx].participants = participants;
              toUpdate[updateIdx].participant_ids = participantIds;
            } else {
                toUpdate.push({
                  id: original.id, 
                  start_time: toJSDate(original.startTime).toISOString(),
                  participants, 
                  participant_ids: participantIds
                });
            }
          }
          toDelete.push(slot.id);
        } else {
          seen.set(time, { ...slot, participants: [...(slot.participants || [])], participantIds: [...(slot.participantIds || [])] });
        }
      });

      if (toDelete.length === 0 && toUpdate.length === 0) {
        toast.info('Nenhum horário duplicado encontrado.');
        return;
      }

      // Handle updates
      if (toUpdate.length > 0) {
        const { error: updateError } = await supabase.from('adoration_slots').upsert(toUpdate.map(u => ({
          id: u.id,
          mission_id: missionId,
          start_time: u.start_time,
          participants: u.participants,
          participant_ids: u.participant_ids
        })));
        if (updateError) throw updateError;
      }

      // Handle deletes
      if (toDelete.length > 0) {
        const { error: deleteError } = await supabase.from('adoration_slots').delete().in('id', toDelete);
        if (deleteError) throw deleteError;
      }

      toast.success(`${toDelete.length} horários duplicados removidos e participantes mesclados!`);
    } catch (error) {
      handleSupabaseError(error, 'delete', `slots/deduplicate`);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <>
        <Toaster position="top-center" richColors />
        <div className="min-h-screen bg-[#FBF6E9] flex items-center justify-center">
          <motion.div 
            animate={{ rotate: 360 }}
            transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
            className="w-8 h-8 border-4 border-[#9A6F08] border-t-transparent rounded-full"
          />
        </div>
      </>
    );
  }

  if (!user) {
    return (
      <>
        <Toaster position="top-center" richColors />
        <div className="min-h-screen bg-[#FBF6E9] flex flex-col items-center justify-center p-6">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="max-w-md w-full bg-white rounded-[32px] p-10 shadow-xl"
          >
            <img src="/logo.png" alt="Adoração Sh" className="w-28 h-28 rounded-[28px] shadow-md mx-auto mb-8" />
            <h1 className="text-4xl font-serif text-[#2A2112] mb-2 text-center">Adoração Shalom</h1>
            <p className="text-[#9A6F08] mb-8 font-serif italic text-center">Organize seus momentos de fé e adoração.</p>
            
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#9A6F08] uppercase tracking-wider mb-1 ml-4">Email</label>
                <input 
                  type="email" 
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-6 py-4 bg-[#FBF6E9] rounded-full text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6F08]/20"
                  placeholder="exemplo@email.com"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#9A6F08] uppercase tracking-wider mb-1 ml-4">Senha</label>
                <input 
                  type="password" 
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-6 py-4 bg-[#FBF6E9] rounded-full text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6F08]/20"
                  placeholder="••••••••"
                />
              </div>
              
              {!isSignUp && (
                <div className="flex justify-end px-4">
                  <button 
                    type="button"
                    onClick={handleResetPassword}
                    disabled={isResettingPassword}
                    className="text-[10px] font-bold text-[#9A6F08] uppercase tracking-widest hover:underline disabled:opacity-50"
                  >
                    {isResettingPassword ? 'Enviando...' : 'Esqueci minha senha'}
                  </button>
                </div>
              )}
              
              <button 
                type="submit"
                disabled={isLoggingIn}
                className="w-full bg-[#9A6F08] text-white py-4 rounded-full font-medium hover:bg-[#7F5A05] transition-colors flex items-center justify-center gap-3 disabled:opacity-50 mt-4"
              >
                {isLoggingIn ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : null}
                {isLoggingIn ? 'Processando...' : (isSignUp ? 'Criar Conta' : 'Entrar')}
              </button>
            </form>
              <div className="mt-6 space-y-3">
                <div className="flex items-center gap-3 text-xs text-slate-400">
                  <span className="h-px flex-1 bg-slate-200" />
                  ou
                  <span className="h-px flex-1 bg-slate-200" />
                </div>
                <GoogleLogin supabase={supabase as any} onError={(m: string) => alert(m)} />
                <p className="text-center text-xs text-slate-500">Use o mesmo e-mail do seu cadastro.</p>
              </div>

            <button 
              onClick={() => setIsSignUp(!isSignUp)}
              className="w-full text-[#9A6F08] text-sm mt-6 hover:underline"
            >
              {isSignUp ? 'Já tem uma conta? Entre aqui' : 'Não tem uma conta? Cadastre-se'}
            </button>
          </motion.div>
        </div>
      </>
    );
  }

  if (profile && profile.ativo === false && profile.role !== 'admin') {
    return (
      <>
        <Toaster position="top-center" richColors />
        <div className="min-h-screen bg-[#FBF6E9] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-[32px] p-10 shadow-xl text-center">
            <div className="w-16 h-16 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-6 text-amber-600">
              <Lock size={28} />
            </div>
            <h2 className="text-2xl font-serif text-[#2A2112] mb-3">Acesso desativado</h2>
            <p className="text-[#9A6F08] mb-8">
              Seu cadastro está inativo no cadastro central da Comunidade. Se isso for um engano, fale com o responsável da sua missão ou regional.
            </p>
            <button onClick={handleLogout} className="text-[#9A6F08] inline-flex items-center gap-2 hover:underline">
              <LogOut size={18} /> Sair
            </button>
          </div>
        </div>
      </>
    );
  }

  if (!profile?.missionId && !isAdmin) {
    return (
      <>
        <Toaster position="top-center" richColors />
        <div className="min-h-screen bg-[#FBF6E9] p-6 md:p-10">
          <div className="max-w-4xl mx-auto">
            <div className="flex justify-between items-center mb-10">
              <h1 className="text-4xl font-serif">Escolha sua Missão</h1>
              <button onClick={handleLogout} className="text-[#9A6F08] flex items-center gap-2 hover:underline">
                <LogOut size={18} /> Sair
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {missions.map(mission => (
                <MissionCard 
                  key={mission.id} 
                  mission={mission} 
                  onClick={() => selectMission(mission.id)} 
                />
              ))}
            </div>
          </div>
        </div>
      </>
    );
  }

  const filteredMissions = missions.filter(m => (m.name || '').toLowerCase().includes(missionSearch.toLowerCase()));

  if (showProfileSetup) {
    return (
      <>
        <Toaster position="top-center" richColors />
        <div className="min-h-screen bg-[#FBF6E9] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-[32px] p-10 shadow-xl">
            <h2 className="text-2xl font-serif text-[#2A2112] mb-6">Complete seu Perfil</h2>
            <p className="text-[#9A6F08] mb-8">Precisamos de algumas informações para que você possa participar da adoração.</p>
            <form onSubmit={(e) => {
              e.preventDefault();
              const formData = new FormData(e.currentTarget);
              const fullName = formData.get('fullName') as string;
              const phone = formData.get('phone') as string;
              const engagement = formData.get('engagement') as any;
              const formativeLevel = formData.get('formativeLevel') as any;
              const missionId = formData.get('missionId') as string;
              
              updateProfile({ 
                fullName, 
                phone, 
                engagement, 
                missionId,
                status: 'active',
                formativeLevel: (engagement === 'Cal' || engagement === 'CV') ? formativeLevel : null 
              });
            }}>
              <div className="space-y-6">
                <div>
                  <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Missão</label>
                  <div className="relative">
                    <input 
                      type="text"
                      placeholder="Buscar missão..."
                      className="w-full border-b-2 border-[#9A6F08] py-2 mb-2 focus:outline-none focus:border-[#2A2112] transition-colors bg-transparent text-sm"
                      value={missionSearch || ''}
                      onChange={(e) => setMissionSearch(e.target.value)}
                    />
                    <select 
                      name="missionId"
                      required={!isAdmin}
                      className="w-full border-b-2 border-[#9A6F08] py-3 focus:outline-none focus:border-[#2A2112] transition-colors bg-transparent"
                    >
                      <option value="">Selecione sua missão...</option>
                      {filteredMissions.map(m => (
                        <option key={m.id} value={m.id}>{m.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Nome Completo</label>
                  <input 
                    name="fullName"
                    type="text" 
                    placeholder="Seu nome completo"
                    required
                    className="w-full border-b-2 border-[#9A6F08] py-3 focus:outline-none focus:border-[#2A2112] transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Telefone</label>
                  <input 
                    name="phone"
                    type="tel" 
                    placeholder="(00) 00000-0000"
                    required
                    className="w-full border-b-2 border-[#9A6F08] py-3 focus:outline-none focus:border-[#2A2112] transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Engajamento</label>
                  <select 
                    name="engagement"
                    required
                    className="w-full border-b-2 border-[#9A6F08] py-3 focus:outline-none focus:border-[#2A2112] transition-colors bg-transparent"
                    onChange={(e) => {
                      const levelDiv = document.getElementById('formative-level-div');
                      if (levelDiv) {
                        if (e.target.value === 'Cal' || e.target.value === 'CV') {
                          levelDiv.classList.remove('hidden');
                        } else {
                          levelDiv.classList.add('hidden');
                        }
                      }
                    }}
                  >
                    <option value="">Selecione...</option>
                    <option value="Amigo">Amigo</option>
                    <option value="Obra">Obra</option>
                    <option value="Cal">Cal</option>
                    <option value="CV">CV</option>
                  </select>
                </div>
                <div id="formative-level-div" className="hidden">
                  <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Nível Formativo</label>
                  <select 
                    name="formativeLevel"
                    className="w-full border-b-2 border-[#9A6F08] py-3 focus:outline-none focus:border-[#2A2112] transition-colors bg-transparent"
                  >
                    <option value="">Selecione...</option>
                    <option value="P1">P1</option>
                    <option value="P2">P2</option>
                    <option value="D1">D1</option>
                    <option value="D2">D2</option>
                    <option value="Temporário">Temporário</option>
                    <option value="Definitivo">Definitivo</option>
                  </select>
                </div>
              </div>
              <button 
                type="submit"
                disabled={isSubmitting}
                className="w-full bg-[#9A6F08] text-white py-4 rounded-full font-medium hover:bg-[#7F5A05] transition-colors mt-10 disabled:opacity-50"
              >
                {isSubmitting ? 'Salvando...' : 'Salvar e Continuar'}
              </button>
            </form>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Toaster position="top-center" richColors />
      <div className="min-h-screen bg-[#FBF6E9] text-[#2A2112] font-sans">
      {/* Header */}
      <header className="bg-white border-b border-[#E9DDBE] sticky top-0 z-50">
        <div className="max-w-5xl mx-auto px-6 h-20 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button 
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              className="lg:hidden p-2 hover:bg-[#FBF6E9] rounded-full transition-colors"
            >
              {isMenuOpen ? <X /> : <Menu />}
            </button>
            <div className="flex items-center gap-3">
              <img src="/logo.png" alt="Adoração Sh" className="w-10 h-10 rounded-xl" />
              <h1 className="text-xl font-serif font-bold tracking-tight">Adoração Sh</h1>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            <button 
              onClick={() => setView('profile')}
              className="flex items-center gap-4 hover:opacity-80 transition-opacity"
            >
              <div className="hidden md:flex flex-col items-end">
                <span className="text-sm font-medium">{profile?.displayName}</span>
                <span className="text-[10px] uppercase tracking-widest text-[#9A6F08]">{profile?.role}</span>
              </div>
              <img referrerPolicy="no-referrer" 
                src={profile?.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(profile?.displayName || 'U')}&background=9A6F08&color=fff`} 
                className="w-10 h-10 rounded-full border-2 border-[#9A6F08] object-cover" 
                alt="Profile" 
              />
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-5xl mx-auto flex">
        {/* Menu Overlay for Mobile */}
        <AnimatePresence>
          {isMenuOpen && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMenuOpen(false)}
              className="fixed inset-0 bg-black/20 backdrop-blur-sm z-30 lg:hidden"
            />
          )}
        </AnimatePresence>

        {/* Sidebar */}
        <aside 
          ref={sidebarRef}
          className={cn(
            "fixed inset-y-0 left-0 z-40 w-64 bg-white border-r border-[#E9DDBE] transform transition-transform duration-300 lg:relative lg:translate-x-0 overflow-y-auto flex flex-col h-full",
            isMenuOpen ? "translate-x-0" : "-translate-x-full"
          )}
        >
          <div className="p-6 space-y-2 mt-20 lg:mt-0 flex-1">
            <SidebarItem 
              icon={<Calendar size={20} />} 
              label="Missões" 
              active={view === 'missions'} 
              onClick={() => { setView('missions'); setIsMenuOpen(false); }} 
            />
            <SidebarItem 
              icon={<Clock size={20} />} 
              label="Horários" 
              active={view === 'schedule'} 
              onClick={() => { setView('schedule'); setIsMenuOpen(false); }} 
            />
            <SidebarItem 
              icon={<CalendarDays size={20} />} 
              label="Meus Horários" 
              active={view === 'my-slots'} 
              onClick={() => { setView('my-slots'); setIsMenuOpen(false); }} 
            />
            <SidebarItem 
              icon={<Bell size={20} />} 
              label="Notificações" 
              active={view === 'notifications'} 
              onClick={() => { setView('notifications'); setIsMenuOpen(false); }} 
              badge={notifications.filter(n => !n.read).length || undefined}
            />
            {isAdmin && (
              <SidebarItem 
                icon={<ExternalLink size={20} />} 
                label="Todas Adorações" 
                active={view === 'all-adorations'} 
                onClick={() => { setView('all-adorations'); setIsMenuOpen(false); }} 
              />
            )}
            <SidebarItem 
              icon={<UserIcon size={20} />} 
              label="Perfil" 
              active={view === 'profile'} 
              onClick={() => { setView('profile'); setIsMenuOpen(false); }} 
            />
            {(isAdmin || selectedMission?.responsibleIds?.includes(user?.id || '') || profile?.missionId === selectedMission?.id) && (
              <SidebarItem 
                icon={<Users size={20} />} 
                label="Membros" 
                active={view === 'members'} 
                onClick={() => { setView('members'); setIsMenuOpen(false); }} 
              />
            )}
            {isAdmin && (
              <SidebarItem 
                icon={<Shield size={20} />} 
                label="Painel Admin" 
                active={view === 'admin'} 
                onClick={() => { setView('admin'); setIsMenuOpen(false); }} 
              />
            )}
            {notificationPermission !== 'granted' && (
              <SidebarItem 
                icon={<Bell size={20} className="text-amber-500" />} 
                label="Ativar Notificações" 
                onClick={requestNotificationPermission} 
              />
            )}
            <div className="pt-6"><ThemeToggle compact /></div>
            <div className="pt-10">
              <SidebarItem 
                icon={<LogOut size={20} />} 
                label="Sair" 
                onClick={handleLogout} 
              />
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 p-6 md:p-10">
          <AnimatePresence mode="wait">
            {view === 'notifications' && (
              <motion.div 
                key="notifications"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="max-w-2xl mx-auto w-full"
              >
                <div className="mb-10 flex items-center justify-between">
                  <div>
                    <h2 className="text-3xl font-serif mb-2">Notificações</h2>
                    <p className="text-[#9A6F08] italic">Acompanhe as novidades e avisos da sua missão.</p>
                  </div>
                  {notifications.some(n => !n.read) && (
                    <button 
                      onClick={() => notifications.filter(n => !n.read).forEach(n => markNotificationAsRead(n.id))}
                      className="text-xs font-bold text-[#9A6F08] underline"
                    >
                      Marcar todas como lidas
                    </button>
                  )}
                </div>

                <div className="bg-white rounded-[32px] p-8 border border-[#E9DDBE] mb-8">
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-6">
                    <div className="flex items-center gap-4">
                      <div className={cn(
                        "w-12 h-12 rounded-2xl flex items-center justify-center shadow-sm",
                        notificationPermission === 'granted' ? "bg-green-50 text-green-600" : "bg-amber-50 text-amber-600"
                      )}>
                        <Bell size={24} />
                      </div>
                      <div>
                        <h4 className="font-bold text-[#2A2112]">Status das Notificações</h4>
                        <p className="text-sm text-[#9A6F08] italic">
                          {notificationPermission === 'granted' 
                            ? 'Notificações ativadas no seu navegador.' 
                            : 'Notificações desativadas ou não solicitadas.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
                      {notificationPermission !== 'granted' && (
                        <button 
                          onClick={requestNotificationPermission}
                          className="bg-[#9A6F08] text-white px-6 py-3 rounded-full font-bold hover:bg-[#7F5A05] transition-colors shadow-lg shadow-[#9A6F08]/20 flex items-center justify-center gap-2"
                        >
                          <CheckCircle2 size={18} /> Ativar no Dispositivo
                        </button>
                      )}
                      {deferredPrompt && (
                        <button 
                          onClick={installApp}
                          className="bg-white text-[#9A6F08] border-2 border-[#9A6F08] px-6 py-3 rounded-full font-bold hover:bg-[#FBF6E9] transition-colors flex items-center justify-center gap-2"
                        >
                          <Download size={18} /> Instalar Aplicativo
                        </button>
                      )}
                    </div>
                  </div>
                  
                  {notificationPermission !== 'granted' && (
                    <div className="mt-6 p-6 bg-[#FBF6E9] rounded-[24px] space-y-4">
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 bg-white rounded-xl flex items-center justify-center text-[#9A6F08] shrink-0">
                          <AlertCircle size={18} />
                        </div>
                        <div>
                          <p className="text-sm font-bold text-[#9A6F08]">Como ativar as notificações?</p>
                          <p className="text-xs text-[#9A6F08] opacity-70 mt-1">
                            Para receber avisos em tempo real sobre seus horários e missões, siga os passos abaixo:
                          </p>
                        </div>
                      </div>
                      
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="bg-white p-4 rounded-2xl border border-[#9A6F08]/10">
                          <p className="text-xs font-bold text-[#9A6F08] mb-2 flex items-center gap-2">
                            <span className="w-5 h-5 bg-[#9A6F08] text-white rounded-full flex items-center justify-center text-[10px]">1</span>
                            No Android / PC
                          </p>
                          <p className="text-[11px] text-[#9A6F08] leading-relaxed">
                            Clique no botão <span className="font-bold">"Ativar no Dispositivo"</span> acima e aceite a permissão que aparecerá no seu navegador.
                          </p>
                        </div>
                        <div className="bg-white p-4 rounded-2xl border border-[#9A6F08]/10">
                          <p className="text-xs font-bold text-[#9A6F08] mb-2 flex items-center gap-2">
                            <span className="w-5 h-5 bg-[#9A6F08] text-white rounded-full flex items-center justify-center text-[10px]">2</span>
                            No iPhone (iOS)
                          </p>
                          <p className="text-[11px] text-[#9A6F08] leading-relaxed">
                            1. Toque no ícone de <span className="font-bold">Compartilhar</span> (quadrado com seta pra cima).<br/>
                            2. Role para baixo e toque em <span className="font-bold">"Adicionar à Tela de Início"</span>.<br/>
                            3. Abra o app pela tela de início e ative as notificações aqui.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                
                {notifications.length === 0 ? (
                  <div className="bg-white rounded-[32px] p-12 text-center border border-[#E9DDBE]">
                    <Bell className="w-12 h-12 text-[#9A6F08] mx-auto mb-4 opacity-20" />
                    <p className="text-[#9A6F08] font-serif italic">Nenhuma notificação por enquanto.</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {notifications.map(notification => (
                      <div 
                        key={notification.id}
                        className={cn(
                          "bg-white rounded-3xl p-6 border transition-all flex gap-4 group",
                          notification.read ? "border-[#E9DDBE] opacity-70" : "border-[#9A6F08] shadow-md"
                        )}
                      >
                        <div className={cn(
                          "w-12 h-12 rounded-full flex items-center justify-center shrink-0",
                          notification.type === 'vacant_slot' ? "bg-amber-100 text-amber-600" : 
                          notification.type === 'mission_update' ? "bg-blue-100 text-blue-600" : "bg-gray-100 text-gray-600"
                        )}>
                          <Bell size={20} />
                        </div>
                        <div className="flex-1">
                          <div className="flex items-start justify-between mb-1">
                            <h3 className="font-bold text-[#2A2112]">{notification.title}</h3>
                            <span className="text-[10px] text-gray-400 font-medium">
                              {format(toJSDate(notification.createdAt) || new Date(), "d 'de' MMM, HH:mm", { locale: ptBR })}
                            </span>
                          </div>
                          <p className="text-sm text-gray-600 mb-4">{notification.body}</p>
                          <div className="flex items-center justify-between">
                            <div className="flex gap-3">
                              {!notification.read && (
                                <button 
                                  onClick={() => markNotificationAsRead(notification.id)}
                                  className="text-xs font-bold text-[#9A6F08] hover:underline"
                                >
                                  Marcar como lida
                                </button>
                              )}
                              {notification.link && (
                                <button 
                                  onClick={() => {
                                    const params = new URLSearchParams(notification.link?.split('?')[1]);
                                    const missionId = params.get('missionId');
                                    if (missionId) {
                                      const mission = missions.find(m => m.id === missionId);
                                      if (mission) {
                                        setSelectedMission(mission);
                                        setView('schedule');
                                      }
                                    }
                                  }}
                                  className="text-xs font-bold text-[#9A6F08] flex items-center gap-1 hover:underline"
                                >
                                  Ver detalhes <ChevronRight size={12} />
                                </button>
                              )}
                            </div>
                            <button 
                              onClick={() => deleteNotification(notification.id)}
                              className="text-gray-300 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100"
                              title="Excluir"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}

            {view === 'profile' && (
              <motion.div 
                key="profile"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="max-w-2xl mx-auto w-full"
              >
                <div className="bg-white rounded-[32px] sm:rounded-[40px] p-6 sm:p-12 border border-[#E9DDBE] shadow-sm">
                  <div className="flex flex-col items-center mb-10">
                    <div className="relative group">
                      <div 
                        className="cursor-pointer relative"
                        onClick={() => document.getElementById('profile-upload')?.click()}
                      >
                        <img referrerPolicy="no-referrer" 
                          src={profile?.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(profile?.displayName || 'U')}&background=9A6F08&color=fff`} 
                          className="w-24 h-24 sm:w-32 sm:h-32 rounded-full border-4 border-[#9A6F08] shadow-lg mb-4 object-cover" 
                          alt="Profile" 
                        />
                        <div className="absolute inset-0 bg-black/20 rounded-full opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <Upload size={24} className="text-white" />
                        </div>
                      </div>
                      <label 
                        htmlFor="profile-upload"
                        className="absolute bottom-4 right-0 cursor-pointer bg-[#9A6F08] p-2 rounded-full hover:bg-[#7F5A05] transition-all shadow-lg border-2 border-white" 
                        title="Alterar foto"
                      >
                        <Upload size={16} className="text-white" />
                      </label>
                      <input 
                        id="profile-upload"
                        type="file" 
                        accept="image/*" 
                        className="hidden" 
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            if (file.size > 5 * 1024 * 1024) {
                              toast.error('A imagem deve ter no máximo 5MB');
                              return;
                            }
                            const reader = new FileReader();
                            reader.onloadend = async () => {
                              const base64String = reader.result as string;
                              const compressed = await compressImage(base64String);
                              await updateProfile({ photoURL: compressed });
                            };
                            reader.readAsDataURL(file);
                          }
                        }}
                      />
                    </div>
                    <h2 className="text-2xl sm:text-3xl font-serif font-bold text-center">{profile?.displayName}</h2>
                    <p className="text-[#9A6F08] uppercase tracking-widest text-[10px] sm:text-xs font-bold mt-2">{profile?.role}</p>
                    {getGoogleData(user).hasGoogle && (getGoogleData(user).name || getGoogleData(user).photo) && (
                      <button
                        type="button"
                        className="sh-btn sh-btn-secondary mt-4"
                        onClick={async () => {
                          if (!user) return;
                          const g = getGoogleData(user);
                          const patch: Record<string, string> = {};
                          if (g.name) patch.display_name = g.name;
                          if (g.photo) patch.photo_url = g.photo;
                          const { error } = await supabase.from('users').update(patch).eq('uid', user.id);
                          if (error) { handleSupabaseError(error, 'update', `users/${user.id}`); return; }
                          setProfile((prev: any) => prev ? { ...prev, ...(g.name ? { displayName: g.name } : {}), ...(g.photo ? { photoURL: g.photo } : {}) } : prev);
                          const nameInput = document.querySelector('input[name="displayName"]') as HTMLInputElement | null;
                          if (nameInput && g.name) nameInput.value = g.name;
                          toast.success('Nome e foto atualizados com os da sua conta Google.');
                        }}
                      >
                        Usar nome e foto da minha conta Google
                      </button>
                    )}
                  </div>

                  <form onSubmit={async (e) => {
                    e.preventDefault();
                    const formData = new FormData(e.currentTarget);
                    const displayName = formData.get('displayName') as string;
                    const phone = formData.get('phone') as string;
                    const missionId = formData.get('missionId') as string;
                    const engagement = formData.get('engagement') as any;
                    const formativeLevel = formData.get('formativeLevel') as any;
                    await updateProfile({ 
                      displayName, 
                      phone, 
                      missionId,
                      engagement,
                      formativeLevel: (engagement === 'Cal' || engagement === 'CV') ? formativeLevel : null
                    });
                  }} className="space-y-8">
                    <div>
                      <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-3">Missão</label>
                      <div className="relative">
                        <input 
                          type="text"
                          placeholder="Buscar missão..."
                          className="w-full border-b-2 border-[#9A6F08] py-2 mb-2 focus:outline-none focus:border-[#2A2112] transition-colors bg-transparent text-sm"
                          value={missionSearch || ''}
                          onChange={(e) => setMissionSearch(e.target.value)}
                        />
                        <select 
                          name="missionId"
                          defaultValue={profile?.missionId}
                          required
                          className="w-full border-b-2 border-[#9A6F08] py-3 focus:outline-none focus:border-[#2A2112] transition-colors text-lg bg-transparent"
                        >
                          <option value="">Selecione sua missão...</option>
                          {filteredMissions.map(m => (
                            <option key={m.id} value={m.id}>{m.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-3">Nome de Exibição</label>
                      <input 
                        name="displayName"
                        type="text" 
                        defaultValue={profile?.displayName}
                        required
                        className="w-full border-b-2 border-[#9A6F08] py-3 focus:outline-none focus:border-[#2A2112] transition-colors text-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-3">Telefone</label>
                      <input 
                        name="phone"
                        type="tel" 
                        defaultValue={profile?.phone}
                        placeholder="(00) 00000-0000"
                        required
                        className="w-full border-b-2 border-[#9A6F08] py-3 focus:outline-none focus:border-[#2A2112] transition-colors text-lg"
                      />
                    </div>
                    
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                      <div>
                        <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-3">Engajamento</label>
                        <select 
                          name="engagement"
                          defaultValue={profile?.engagement}
                          required
                          className="w-full border-b-2 border-[#9A6F08] py-3 focus:outline-none focus:border-[#2A2112] transition-colors text-lg bg-transparent"
                          onChange={(e) => {
                            const levelDiv = document.getElementById('profile-formative-level-div');
                            if (levelDiv) {
                              if (e.target.value === 'Cal' || e.target.value === 'CV') {
                                levelDiv.classList.remove('hidden');
                              } else {
                                levelDiv.classList.add('hidden');
                              }
                            }
                          }}
                        >
                          <option value="Amigo">Amigo</option>
                          <option value="Obra">Obra</option>
                          <option value="Cal">Cal</option>
                          <option value="CV">CV</option>
                        </select>
                      </div>
                      <div id="profile-formative-level-div" className={cn((profile?.engagement === 'Cal' || profile?.engagement === 'CV') ? "" : "hidden")}>
                        <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-3">Nível Formativo</label>
                        <select 
                          name="formativeLevel"
                          defaultValue={profile?.formativeLevel || ''}
                          className="w-full border-b-2 border-[#9A6F08] py-3 focus:outline-none focus:border-[#2A2112] transition-colors text-lg bg-transparent"
                        >
                          <option value="">Selecione...</option>
                          <option value="P1">P1</option>
                          <option value="P2">P2</option>
                          <option value="D1">D1</option>
                          <option value="D2">D2</option>
                          <option value="Temporário">Temporário</option>
                          <option value="Definitivo">Definitivo</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-3">E-mail</label>
                      <input 
                        type="email" 
                        value={profile?.email || ''}
                        disabled
                        className="w-full border-b-2 border-gray-200 py-3 text-gray-400 cursor-not-allowed text-lg"
                      />
                      <p className="text-[10px] text-gray-400 mt-2 italic">O e-mail é vinculado à sua conta Google e não pode ser alterado.</p>
                    </div>

                    <div className="pt-6">
                      <button className="w-full bg-[#9A6F08] text-white py-4 rounded-full font-bold hover:bg-[#7F5A05] shadow-lg hover:shadow-xl transition-all flex items-center justify-center gap-2">
                        <CheckCircle2 size={20} />
                        Salvar Alterações
                      </button>
                    </div>
                  </form>

                  <div className="pt-10 border-t border-[#E9DDBE] mt-10">
                    <h3 className="text-xl font-serif font-bold mb-6">Alterar Senha</h3>
                    <form onSubmit={handleUpdatePassword} className="space-y-6">
                      <div>
                        <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-3">Nova Senha</label>
                        <div className="relative">
                          <input 
                            type="password" 
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Mínimo 6 caracteres"
                            className="w-full border-b-2 border-[#9A6F08] py-3 focus:outline-none focus:border-[#2A2112] transition-colors text-lg"
                          />
                          <Lock size={18} className="absolute right-0 top-1/2 -translate-y-1/2 text-[#9A6F08] opacity-50" />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-3">Confirmar Nova Senha</label>
                        <div className="relative">
                          <input 
                            type="password" 
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            className="w-full border-b-2 border-[#9A6F08] py-3 focus:outline-none focus:border-[#2A2112] transition-colors text-lg"
                          />
                          <Lock size={18} className="absolute right-0 top-1/2 -translate-y-1/2 text-[#9A6F08] opacity-50" />
                        </div>
                      </div>
                      <button 
                        type="submit"
                        disabled={isUpdatingPassword}
                        className="w-full bg-[#2A2112] text-white py-4 rounded-full font-bold hover:bg-black transition-all shadow-lg text-lg flex items-center justify-center gap-2"
                      >
                        {isUpdatingPassword ? 'Alterando...' : 'Alterar Senha'}
                      </button>
                    </form>
                  </div>
                </div>
              </motion.div>
            )}

            {view === 'missions' && (
              <motion.div 
                key="missions"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
              >
                {/* Vacant Slots Alert Section */}
                {(isAdmin || missions.some(m => m.responsibleIds?.includes(user?.id || ''))) && vacantSlotsNext6h.length > 0 && (
                  <div className="mb-10 bg-red-50 border border-red-100 rounded-[32px] p-6 sm:p-8">
                    <div className="flex items-center gap-3 mb-6">
                      <AlertTriangle className="text-red-600" size={24} />
                      <div>
                        <h3 className="text-lg font-serif font-bold text-red-900">Horários Vagos (Próximas 6h)</h3>
                        <p className="text-red-700 text-xs italic">Atenção: Estes horários estão sem adoradores confirmados.</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {vacantSlotsNext6h
                        .filter(slot => isAdmin || missions.find(m => m.id === (slot as any).missionId)?.responsibleIds?.includes(user?.id || ''))
                        .map(slot => (
                        <div key={slot.id} className="bg-white border border-red-100 rounded-2xl p-4 shadow-sm hover:shadow-md transition-all">
                          <h4 className="font-bold text-[#9A6F08] text-sm">{slot.name || 'Adoração'}</h4>
                          <p className="text-[#9A6F08] text-[10px] uppercase tracking-widest font-bold opacity-60 mt-1">
                            {format(toJSDate(slot.startTime), "HH:mm 'de' EEEE", { locale: ptBR })}
                          </p>
                          <p className="text-[#9A6F08] text-[10px] mt-2 italic">
                            Missão: {missions.find(m => m.id === (slot as any).missionId)?.name}
                          </p>
                          <button 
                            onClick={() => {
                              const mission = missions.find(m => m.id === (slot as any).missionId);
                              if (mission) {
                                setSelectedMission(mission);
                                setView('schedule');
                              }
                            }}
                            className="mt-3 text-[10px] font-bold text-red-700 underline flex items-center gap-1 hover:text-red-900"
                          >
                            Ver na Escala <ChevronRight size={10} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {!isAdmin ? (
                  <div className="bg-white rounded-[32px] p-12 text-center border border-[#E9DDBE]">
                    <Shield className="w-12 h-12 text-[#9A6F08] mx-auto mb-4 opacity-20" />
                    <h2 className="text-2xl font-serif mb-4">Acesso Restrito</h2>
                    <p className="text-[#9A6F08] font-serif italic mb-8">Você só tem acesso à escala da sua missão selecionada.</p>
                    <button 
                      onClick={() => setView('schedule')}
                      className="bg-[#9A6F08] text-white px-8 py-3 rounded-full font-medium hover:bg-[#7F5A05] transition-colors"
                    >
                      Voltar para Escala
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between mb-10">
                      <h2 className="text-3xl font-serif">Minhas Missões</h2>
                      {isAdmin && (
                        <button 
                          onClick={() => {
                            setEditingMissionId(null);
                            setNewMissionData({ name: '', description: '' });
                            setIsMissionModalOpen(true);
                          }}
                          className="bg-[#9A6F08] text-white px-6 py-3 rounded-full flex items-center gap-2 hover:bg-[#7F5A05] transition-colors shadow-lg shadow-[#9A6F08]/20"
                        >
                          <Plus size={20} /> Nova Missão
                        </button>
                      )}
                    </div>
                    
                    {missions.length === 0 ? (
                      <div className="bg-white rounded-[32px] p-12 text-center border border-[#E9DDBE]">
                        <Users className="w-12 h-12 text-[#9A6F08] mx-auto mb-4 opacity-20" />
                        <p className="text-[#9A6F08] font-serif italic">Você ainda não faz parte de nenhuma missão.</p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {missions
                          .filter(mission => isAdmin || mission.id === profile?.missionId)
                          .map(mission => {
                            const isResponsible = isAdmin || mission.responsibleIds?.includes(user?.id || '');
                            const isMember = isAdmin || profile?.missionId === mission.id || isResponsible;
                            return (
                              <MissionCard 
                                key={mission.id} 
                                mission={mission} 
                                onClick={() => {
                                  setSelectedMission(mission);
                                  setView('schedule');
                                }}
                                onShare={() => handleShare(mission)}
                                onAddSlot={isMember ? () => {
                                  setSelectedMission(mission);
                                  setEditingSlotId(null);
                                  setNewSlotData({
                                    name: '',
                                    startDate: format(new Date(), 'yyyy-MM-dd'),
                                    startTime: '08:00',
                                    endDate: format(new Date(), 'yyyy-MM-dd'),
                                    endTime: '09:00',
                                    isMass: false,
                                    isCancelled: false,
                                    isWeekly: false,
                                    isPerpetual: false,
                                    applyToFuture: false,
                                    makePerpetual: false,
                                    selectedDays: [],
                                    weeklyParticipants: []
                                  });
                                  setIsSlotModalOpen(true);
                                } : undefined}
                              />
                            );
                          })}
                      </div>
                    )}
                  </>
                )}
              </motion.div>
            )}

            {view === 'my-slots' && (
              <motion.div 
                key="my-slots"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
              >
                <div className="mb-10">
                  <h2 className="text-3xl font-serif mb-2">Meus Horários</h2>
                  <p className="text-[#9A6F08] italic">Todos os horários que você se engajou em todas as missões.</p>
                </div>
                
                {mySlots.length === 0 ? (
                  <div className="bg-white rounded-[32px] p-12 text-center border border-[#E9DDBE]">
                    <Clock className="w-12 h-12 text-[#9A6F08] mx-auto mb-4 opacity-20" />
                    <p className="text-[#9A6F08] font-serif italic">Você ainda não se engajou em nenhum horário.</p>
                    <button 
                      onClick={() => setView('schedule')}
                      className="mt-6 bg-[#9A6F08] text-white px-8 py-3 rounded-full font-medium hover:bg-[#7F5A05] transition-colors"
                    >
                      Ver Horários Disponíveis
                    </button>
                  </div>
                ) : (
                  <div className="space-y-8">
                    {/* Upcoming Slots */}
                    {mySlots.filter(s => toJSDate(s.startTime) >= currentTime).length > 0 && (
                      <div className="space-y-4">
                        <h3 className="text-lg font-serif font-bold text-[#9A6F08]">Próximos Horários</h3>
                        <div className="grid grid-cols-1 gap-4">
                          {mySlots.filter(s => toJSDate(s.startTime) >= currentTime).map(slot => (
                            <SlotCard 
                              key={slot.id} 
                              slot={slot} 
                              userId={user?.id || ''}
                              onJoin={() => {
                                if (slot.seriesId && slot.type === 'weekly') {
                                  setRecurringAction({ type: 'join', slot });
                                  setIsRecurringConfirmOpen(true);
                                } else {
                                  joinSlot(slot, (slot as any).missionId);
                                }
                              }}
                              onLeave={() => {
                                if (slot.seriesId && slot.type === 'weekly') {
                                  setRecurringAction({ type: 'leave', slot });
                                  setIsRecurringConfirmOpen(true);
                                } else {
                                  leaveSlot(slot, (slot as any).missionId);
                                }
                              }}
                              isAdmin={isAdmin}
                              isResponsible={isMember}
                              onEdit={() => {
                                const mission = missions.find(m => m.id === (slot as any).missionId);
                                if (mission) setSelectedMission(mission);
                                setEditingSlotId(slot.id);
                                setNewSlotData({
                                  name: slot.name || '',
                                  startDate: format(toJSDate(slot.startTime), 'yyyy-MM-dd'),
                                  startTime: format(toJSDate(slot.startTime), 'HH:mm'),
                                  endDate: slot.endTime ? format(toJSDate(slot.endTime), 'yyyy-MM-dd') : format(toJSDate(slot.startTime), 'yyyy-MM-dd'),
                                  endTime: slot.endTime ? format(toJSDate(slot.endTime), 'HH:mm') : format(addHours(toJSDate(slot.startTime), 1), 'HH:mm'),
                                  isMass: slot.isMass || false,
                                  isCancelled: slot.isCancelled || false,
                                  isWeekly: slot.type === 'weekly',
                                  isPerpetual: slot.type === 'perpetual',
                                  makePerpetual: false,
                                  applyToFuture: !!slot.seriesId,
                                  selectedDays: [],
                                  weeklyParticipants: []
                                });
                                setIsSlotModalOpen(true);
                              }}
                              onToggleStatus={(updates) => {
                                if (slot.seriesId && slot.type === 'weekly') {
                                  setRecurringAction({ type: 'update', slot, updates });
                                  setIsRecurringConfirmOpen(true);
                                } else {
                                  toggleSlotStatus(slot.id, updates, (slot as any).missionId);
                                }
                              }}
                              onParticipantClick={(p) => setSelectedParticipant({ participant: p, slot })}
                              showMissionName={true}
                              missionMembers={missionMembers}
                              allUsers={allUsers}
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Past Slots (History) */}
                    {mySlots.filter(s => toJSDate(s.startTime) < currentTime).length > 0 && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <h3 className="text-lg font-serif font-bold text-[#9A6F08] opacity-60">Histórico</h3>
                          <button 
                            onClick={() => setShowHistory(!showHistory)}
                            className="text-xs font-bold text-[#9A6F08] underline"
                          >
                            {showHistory ? 'Ocultar' : 'Ver Tudo'}
                          </button>
                        </div>
                        {showHistory && (
                          <div className="grid grid-cols-1 gap-4 opacity-70">
                            {mySlots.filter(s => toJSDate(s.startTime) < currentTime).sort((a, b) => toJSDate(b.startTime).getTime() - toJSDate(a.startTime).getTime()).map(slot => (
                              <SlotCard 
                                key={slot.id} 
                                slot={slot} 
                                userId={user?.id || ''}
                                onJoin={() => {
                                  if (slot.seriesId && slot.type === 'weekly') {
                                    setRecurringAction({ type: 'join', slot });
                                    setIsRecurringConfirmOpen(true);
                                  } else {
                                    joinSlot(slot, (slot as any).missionId);
                                  }
                                }}
                                onLeave={() => {
                                  if (slot.seriesId && slot.type === 'weekly') {
                                    setRecurringAction({ type: 'leave', slot });
                                    setIsRecurringConfirmOpen(true);
                                  } else {
                                    leaveSlot(slot, (slot as any).missionId);
                                  }
                                }}
                                isAdmin={isAdmin}
                                isResponsible={isMember}
                                onEdit={() => {
                                  const mission = missions.find(m => m.id === (slot as any).missionId);
                                  if (mission) setSelectedMission(mission);
                                  setEditingSlotId(slot.id);
                                  setNewSlotData({
                                    name: slot.name || '',
                                    startDate: format(toJSDate(slot.startTime), 'yyyy-MM-dd'),
                                    startTime: format(toJSDate(slot.startTime), 'HH:mm'),
                                    endDate: slot.endTime ? format(toJSDate(slot.endTime), 'yyyy-MM-dd') : format(toJSDate(slot.startTime), 'yyyy-MM-dd'),
                                    endTime: slot.endTime ? format(toJSDate(slot.endTime), 'HH:mm') : format(addHours(toJSDate(slot.startTime), 1), 'HH:mm'),
                                    isMass: slot.isMass || false,
                                    isCancelled: slot.isCancelled || false,
                                    isWeekly: slot.type === 'weekly',
                                    isPerpetual: slot.type === 'perpetual',
                                    makePerpetual: false,
                                    applyToFuture: !!slot.seriesId,
                                    selectedDays: [],
                                    weeklyParticipants: []
                                  });
                                  setIsSlotModalOpen(true);
                                }}
                                onToggleStatus={(updates) => {
                                  if (slot.seriesId && slot.type === 'weekly') {
                                    setRecurringAction({ type: 'update', slot, updates });
                                    setIsRecurringConfirmOpen(true);
                                  } else {
                                    toggleSlotStatus(slot.id, updates, (slot as any).missionId);
                                  }
                                }}
                                onParticipantClick={(p) => setSelectedParticipant({ participant: p, slot })}
                                showMissionName={true}
                                missionMembers={missionMembers}
                                allUsers={allUsers}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            )}

            {view === 'all-adorations' && isAdmin && (
              <motion.div 
                key="all-adorations"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
              >
                <div className="mb-10">
                  <h2 className="text-3xl font-serif mb-2">Todas as Adorações</h2>
                  <p className="text-[#9A6F08] italic">Visão global de todas as missões e seus grupos de adoração.</p>
                </div>
                
                {missions.length === 0 ? (
                  <div className="bg-white rounded-[32px] p-12 text-center border border-[#E9DDBE]">
                    <Clock className="w-12 h-12 text-[#9A6F08] mx-auto mb-4 opacity-20" />
                    <p className="text-[#9A6F08] font-serif italic">Nenhuma missão encontrada.</p>
                  </div>
                ) : (
                  <div className="space-y-10">
                    {missions.map(mission => {
                      const missionSlots = allAdorations.filter(s => (s as any).missionId === mission.id);
                      const adorationGroups = Array.from(new Set(missionSlots.map(s => s.name || 'Adoração Sem Nome')));
                      
                      return (
                        <div key={mission.id} className="space-y-4">
                          <h3 className="text-xl font-serif font-bold border-b border-[#E9DDBE] pb-2">{mission.name}</h3>
                          {adorationGroups.length === 0 ? (
                            <p className="text-[#9A6F08] text-sm italic opacity-60">Nenhuma adoração cadastrada nesta missão.</p>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                              {adorationGroups.map(name => (
                                <button
                                  key={name}
                                  onClick={() => {
                                    setSelectedMission(mission);
                                    setSelectedAdorationName(name);
                                    setView('schedule');
                                  }}
                                  className="bg-white rounded-3xl p-6 border border-[#E9DDBE] shadow-sm hover:shadow-md transition-all text-left"
                                >
                                  <h4 className="text-lg font-serif font-bold text-[#9A6F08]">{name}</h4>
                                  <p className="text-[#9A6F08] text-xs uppercase tracking-widest font-bold opacity-60 mt-1">
                                    {missionSlots.filter(s => (s.name || 'Adoração Sem Nome') === name).length} Horários
                                  </p>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}

            {view === 'schedule' && (
              <motion.div 
                key="schedule"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
              >
                {!selectedMission ? (
                  <div className="bg-white rounded-[32px] p-12 text-center border border-[#E9DDBE]">
                    <Clock className="w-12 h-12 text-[#9A6F08] mx-auto mb-4 opacity-20" />
                    <h2 className="text-2xl font-serif mb-4">Nenhuma Missão Selecionada</h2>
                    <p className="text-[#9A6F08] font-serif italic mb-8">Selecione uma missão para visualizar a escala de horários.</p>
                    <button 
                      onClick={() => setView('missions')}
                      className="bg-[#9A6F08] text-white px-8 py-3 rounded-full font-medium hover:bg-[#7F5A05] transition-colors"
                    >
                      Ver Minhas Missões
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-8 gap-4">
                      <div className="flex items-center gap-4">
                        <button 
                          onClick={() => setView('missions')}
                          className="p-2 hover:bg-white rounded-full transition-colors"
                        >
                          <ChevronLeft />
                        </button>
                        <div className="flex-1">
                          <h2 className="text-2xl sm:text-3xl font-serif">{selectedMission.name}</h2>
                          <p className="text-[#9A6F08] text-sm italic">{selectedMission.description}</p>
                        </div>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
                        <div className="relative flex-1 sm:w-72">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9A6F08] opacity-40" size={16} />
                          <input 
                            type="text"
                            placeholder="Pesquisar por dia (ex: segunda) ou hora..."
                            value={slotSearch || ''}
                            onChange={(e) => setSlotSearch(e.target.value)}
                            className="w-full bg-white border border-[#E9DDBE] rounded-full py-2.5 pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6F08]/20 transition-all shadow-sm"
                          />
                        </div>
                        <div className="flex gap-2">
                          <button 
                            onClick={() => handleShare()}
                            className="flex-1 sm:flex-none px-4 py-2 rounded-full text-xs sm:text-sm flex items-center justify-center gap-2 border-2 border-[#9A6F08] text-[#9A6F08] hover:bg-[#9A6F08]/5 transition-all"
                            title="Compartilhar Escala"
                          >
                            <Share2 size={16} /> <span className="hidden sm:inline">Compartilhar</span>
                          </button>
                          <button 
                            onClick={() => setShowHistory(!showHistory)}
                            className={`flex-1 sm:flex-none px-4 py-2 rounded-full text-xs sm:text-sm flex items-center justify-center gap-2 border-2 transition-all ${
                              showHistory 
                                ? 'bg-[#9A6F08] text-white border-[#9A6F08]' 
                                : 'bg-transparent text-[#9A6F08] border-[#9A6F08] hover:bg-[#9A6F08]/5'
                            }`}
                          >
                            <Clock size={16} /> <span className="hidden sm:inline">{showHistory ? 'Ocultar Histórico' : 'Ver Histórico'}</span>
                            <span className="sm:hidden">{showHistory ? 'Ocultar' : 'Histórico'}</span>
                          </button>
                          {(isAdmin || selectedMission?.responsibleIds?.includes(user?.id || '')) && (
                            <button 
                              onClick={() => {
                                setEditingSlotId(null);
                                setNewSlotData({ 
                                  name: '',
                                  startDate: format(new Date(), 'yyyy-MM-dd'), 
                                  startTime: '08:00', 
                                  endDate: format(new Date(), 'yyyy-MM-dd'),
                                  endTime: '09:00',
                                  isMass: false,
                                  isCancelled: false,
                                  isWeekly: false,
                                  isPerpetual: false,
                                  applyToFuture: false,
                                  makePerpetual: false,
                                  selectedDays: [],
                                  weeklyParticipants: []
                                });
                                setIsSlotModalOpen(true);
                              }}
                              className="flex-1 sm:flex-none bg-[#9A6F08] text-white px-4 py-2 rounded-full text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#9A6F08]/20 hover:bg-[#7F5A05] transition-all"
                            >
                              <Plus size={16} /> <span className="hidden sm:inline">Nova Adoração</span><span className="sm:hidden">Nova</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {profile?.status === 'pending' && (
                      <div className="bg-amber-50 border border-amber-200 p-6 rounded-[32px] mb-10 flex items-center gap-4">
                        <Clock className="text-amber-600" />
                        <div>
                          <h4 className="font-bold text-amber-900">Aguardando Acolhimento</h4>
                          <p className="text-amber-700 text-sm">Sua participação nesta missão está sendo analisada pelos responsáveis.</p>
                        </div>
                      </div>
                    )}

                    <div className="space-y-6">
                      {slots.length === 0 ? (
                        <div className="bg-white rounded-[32px] p-12 text-center border border-[#E9DDBE]">
                          <Clock className="w-12 h-12 text-[#9A6F08] mx-auto mb-4 opacity-20" />
                          <p className="text-[#9A6F08] font-serif italic">Nenhum horário disponível para esta missão.</p>
                        </div>
                      ) : !selectedAdorationName ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          {Array.from(new Set(slots.map(s => s.name || 'Adoração Sem Nome'))).map((name: string) => {
                            const groupSlots = slots.filter(s => (s.name || 'Adoração Sem Nome') === name);
                            const filteredGroupSlots = groupSlots.filter(s => {
                              if (!slotSearch) return true;
                              const dateStr = format(toJSDate(s.startTime), 'EEEE dd/MM HH:mm', { locale: ptBR }).toLowerCase();
                              return dateStr.includes(slotSearch.toLowerCase());
                            });

                            if (slotSearch && filteredGroupSlots.length === 0) return null;

                            return (
                              <div key={name} className="relative">
                                <button
                                  onClick={() => setSelectedAdorationName(name)}
                                  className="w-full bg-white rounded-3xl p-6 border border-[#E9DDBE] shadow-sm hover:shadow-md transition-all text-left flex flex-col gap-2 pr-24"
                                >
                                  <div className="flex items-center justify-between">
                                    <h3 className="text-lg font-serif font-bold text-[#9A6F08]">{name}</h3>
                                  </div>
                                  <p className="text-[#9A6F08] text-xs uppercase tracking-widest font-bold opacity-60">
                                    {groupSlots.length} Horários
                                  </p>
                                  <div className="flex items-center gap-1 text-[#9A6F08] text-[10px] font-bold mt-1">
                                    <span>Ver detalhes</span>
                                    <ChevronRight size={12} />
                                  </div>
                                </button>
                                
                                {isMember && (
                                  <div className="absolute top-1/2 -translate-y-1/2 right-6 flex gap-2">
                                    <button 
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const firstSlot = groupSlots[0];
                                        
                                        setOriginalGroupName(name);
                                        setGroupEditName(name);
                                        
                                        if (firstSlot) {
                                        const isMultiSlot = groupSlots.length > 1;
                                        const firstSlotTimeStr = format(toJSDate(firstSlot.startTime), 'HH:mm');
                                        const allSameTime = isMultiSlot && groupSlots.every(s => format(toJSDate(s.startTime), 'HH:mm') === firstSlotTimeStr);
                                        const isPerpetual = isMultiSlot && !allSameTime;

                                        setGroupEditStartDate(format(toJSDate(firstSlot.startTime), 'yyyy-MM-dd'));
                                        setGroupEditStartTime(format(toJSDate(firstSlot.startTime), 'HH:mm'));
                                        setGroupEditIsPerpetual(isPerpetual || !firstSlot.endTime);

                                        if (firstSlot.endTime) {
                                          setGroupEditEndDate(format(toJSDate(firstSlot.endTime), 'yyyy-MM-dd'));
                                          setGroupEditEndTime(format(toJSDate(firstSlot.endTime), 'HH:mm'));
                                        } else {
                                          setGroupEditEndDate(format(toJSDate(firstSlot.startTime), 'yyyy-MM-dd'));
                                          setGroupEditEndTime(format(addHours(toJSDate(firstSlot.startTime), 1), 'HH:mm'));
                                        }
                                      }
                                      
                                      setIsGroupEditModalOpen(true);
                                    }}
                                    className="p-3 bg-[#FBF6E9] rounded-2xl text-[#9A6F08] hover:bg-amber-100 hover:text-amber-700 transition-colors shadow-sm"
                                    title="Renomear Adoração"
                                  >
                                    <Edit size={16} />
                                  </button>
                                  <button 
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (selectedMission) {
                                        setGroupToDelete(name);
                                        setIsDeleteConfirmOpen(true);
                                      }
                                    }}
                                    className="p-3 bg-[#FBF6E9] rounded-2xl text-red-400 hover:bg-red-100 hover:text-red-700 transition-colors shadow-sm"
                                    title="Excluir Adoração"
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                        <>
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-8 gap-4">
                            {(() => {
                              const selectedAdorationSlots = slots.filter(s => (s.name || 'Adoração Sem Nome') === selectedAdorationName);
                              const adorationDuration = selectedAdorationSlots.length > 0 
                                ? (Math.max(...selectedAdorationSlots.map(s => (toJSDate(s.endTime) || toJSDate(s.startTime)).getTime())) - 
                                   Math.min(...selectedAdorationSlots.map(s => toJSDate(s.startTime).getTime()))) / (1000 * 60 * 60 * 24)
                                : 0;
                              
                              return (
                                <>
                                  <div className="flex items-center gap-4">
                                    <button 
                                      onClick={() => setSelectedAdorationName(null)}
                                      className="p-2 hover:bg-white rounded-full transition-colors flex items-center gap-2 text-[#9A6F08] font-bold text-sm"
                                    >
                                      <ChevronLeft size={16} /> <span className="hidden sm:inline">Voltar</span>
                                    </button>
                                    <div className="flex-1">
                                      <h3 className="text-xl sm:text-2xl font-serif font-bold text-[#9A6F08]">{selectedAdorationName}</h3>
                                      <p className="text-[#9A6F08] text-sm italic">Escala de horários</p>
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap gap-3 items-center">
                                    <div className="relative flex-1 min-w-[150px]">
                                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9A6F08] opacity-40" size={14} />
                                      <input 
                                        type="text" 
                                        placeholder="Buscar por dia ou hora..."
                                        className="w-full pl-9 pr-4 py-2 bg-[#FBF6E9] rounded-full text-xs focus:outline-none focus:ring-2 focus:ring-[#9A6F08]/20"
                                        value={slotSearch || ''}
                                        onChange={(e) => setSlotSearch(e.target.value)}
                                      />
                                    </div>
                                    <input 
                                      type="date" 
                                      className="px-4 py-2 bg-[#FBF6E9] rounded-full text-xs focus:outline-none focus:ring-2 focus:ring-[#9A6F08]/20 text-[#9A6F08]"
                                      value={searchDay || ''}
                                      onChange={(e) => setSearchDay(e.target.value)}
                                    />
                                    <input 
                                      type="time" 
                                      className="px-4 py-2 bg-[#FBF6E9] rounded-full text-xs focus:outline-none focus:ring-2 focus:ring-[#9A6F08]/20 text-[#9A6F08]"
                                      value={searchTime || ''}
                                      onChange={(e) => setSearchTime(e.target.value)}
                                    />
                                    {(slotSearch || searchDay || searchTime) && (
                                      <button 
                                        onClick={() => { setSlotSearch(''); setSearchDay(''); setSearchTime(''); }}
                                        className="text-[10px] font-bold text-[#9A6F08] underline"
                                      >
                                        Limpar
                                      </button>
                                    )}
                                  </div>
                                      {(isAdmin || selectedMission?.responsibleIds?.includes(user?.id || '')) && (
                                        <div className="flex flex-wrap gap-2">
                                          <button 
                                            onClick={() => deduplicateSlots(selectedMission.id)}
                                            className="bg-red-50 text-red-700 px-4 py-2 rounded-full text-xs font-bold hover:bg-red-100 transition-colors flex items-center gap-2"
                                            title="Remover horários duplicados"
                                          >
                                            <Trash2 size={14} /> Limpar Duplicados
                                          </button>
                                        </div>
                                      )}
                                </>
                              );
                            })()}
                          </div>
                          {Object.entries(
                            slots
                              .filter(s => (s.name || 'Adoração Sem Nome') === selectedAdorationName)
                              .filter(s => {
                                const slotDate = toJSDate(s.startTime);
                                const isToday = isSameDay(slotDate, currentTime);
                                
                                // Hide past slots for today
                                if (isToday && slotDate < currentTime) return false;
                                
                                // Hide past days
                                if (slotDate < startOfDay(currentTime)) return false;

                                if (searchDay && format(slotDate, 'yyyy-MM-dd') !== searchDay) return false;
                                if (searchTime && format(slotDate, 'HH:mm') !== searchTime) return false;

                                if (!slotSearch) return true;
                                const dateStr = format(slotDate, 'EEEE dd/MM HH:mm', { locale: ptBR }).toLowerCase();
                                return dateStr.includes(slotSearch.toLowerCase());
                              })
                              .reduce((acc, slot) => {
                                const date = format(toJSDate(slot.startTime), 'yyyy-MM-dd');
                                if (!acc[date]) acc[date] = [];
                                acc[date].push(slot);
                                return acc;
                              }, {} as Record<string, ScheduleSlot[]>)
                          ).sort(([a], [b]) => a.localeCompare(b)).map(([date, daySlots]) => (
                            <div key={date} className="space-y-2">
                              <div className="flex items-center gap-4">
                                <h3 className="text-sm font-serif font-bold capitalize text-[#9A6F08] opacity-70">
                                  {format(parseISO(date), "EEEE, d 'de' MMMM", { locale: ptBR })}
                                </h3>
                                <div className="flex-1 h-px bg-[#E9DDBE]" />
                              </div>
                              <div className="grid grid-cols-1 gap-1.5">
                                {(daySlots as ScheduleSlot[]).sort((a, b) => a.startTime.seconds - b.startTime.seconds).map(slot => (
                                    <SlotCard 
                                      key={slot.id} 
                                      slot={slot} 
                                      userId={user?.id || ''}
                                      onJoin={() => {
                                        if (slot.seriesId && slot.type === 'weekly') {
                                          setRecurringAction({ type: 'join', slot });
                                          setIsRecurringConfirmOpen(true);
                                        } else {
                                          joinSlot(slot);
                                        }
                                      }}
                                      onLeave={() => {
                                        if (slot.seriesId && slot.type === 'weekly') {
                                          setRecurringAction({ type: 'leave', slot });
                                          setIsRecurringConfirmOpen(true);
                                        } else {
                                          leaveSlot(slot);
                                        }
                                      }}
                                      isAdmin={isAdmin}
                                      isResponsible={isMember}
                                      onEdit={() => {
                                        setEditingSlotId(slot.id);
                                        setNewSlotData({
                                          name: slot.name || '',
                                          startDate: format(toJSDate(slot.startTime), 'yyyy-MM-dd'),
                                          startTime: format(toJSDate(slot.startTime), 'HH:mm'),
                                          endDate: slot.endTime ? format(toJSDate(slot.endTime), 'yyyy-MM-dd') : format(toJSDate(slot.startTime), 'yyyy-MM-dd'),
                                          endTime: slot.endTime ? format(toJSDate(slot.endTime), 'HH:mm') : format(addHours(toJSDate(slot.startTime), 1), 'HH:mm'),
                                          isMass: slot.isMass || false,
                                          isCancelled: slot.isCancelled || false,
                                          isWeekly: slot.type === 'weekly',
                                          isPerpetual: slot.type === 'perpetual',
                                          applyToFuture: !!slot.seriesId,
                                          makePerpetual: false,
                                          selectedDays: [],
                                          weeklyParticipants: []
                                        });
                                        setIsSlotModalOpen(true);
                                      }}
                                      onToggleStatus={(updates) => {
                                        if (slot.seriesId && slot.type === 'weekly') {
                                          setRecurringAction({ type: 'update', slot, updates });
                                          setIsRecurringConfirmOpen(true);
                                        } else {
                                          toggleSlotStatus(slot.id, updates);
                                        }
                                      }}
                                      onParticipantClick={(p) => setSelectedParticipant({ participant: p, slot })}
                                      missionMembers={missionMembers}
                                      allUsers={allUsers}
                                    />
                                ))}
                              </div>
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                  </>
                )}
              </motion.div>
            )}

            {view === 'admin' && (
              <motion.div 
                key="admin"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
              >
                {/* Vacant Slots Alert Section (Admin View) */}
                {vacantSlotsNext6h.length > 0 && (
                  <div className="mb-10 bg-red-50 border border-red-100 rounded-[32px] p-6 sm:p-8">
                    <div className="flex items-center gap-3 mb-6">
                      <AlertTriangle className="text-red-600" size={24} />
                      <div>
                        <h3 className="text-lg font-serif font-bold text-red-900">Horários Vagos (Próximas 6h) - Global</h3>
                        <p className="text-red-700 text-xs italic">Atenção: Estes horários estão sem adoradores em todas as missões.</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {vacantSlotsNext6h.map(slot => (
                        <div key={slot.id} className="bg-white border border-red-100 rounded-2xl p-4 shadow-sm hover:shadow-md transition-all text-left">
                          <h4 className="font-bold text-[#9A6F08] text-sm">{slot.name || 'Adoração'}</h4>
                          <p className="text-[#9A6F08] text-[10px] uppercase tracking-widest font-bold opacity-60 mt-1">
                            {format(toJSDate(slot.startTime), "HH:mm 'de' EEEE", { locale: ptBR })}
                          </p>
                          <p className="text-[#9A6F08] text-[10px] mt-2 italic">
                            Missão: {missions.find(m => m.id === (slot as any).missionId)?.name}
                          </p>
                          <button 
                            onClick={() => {
                              const mission = missions.find(m => m.id === (slot as any).missionId);
                              if (mission) {
                                setSelectedMission(mission);
                                setView('schedule');
                              }
                            }}
                            className="mt-3 text-[10px] font-bold text-red-700 underline flex items-center gap-1 hover:text-red-900"
                          >
                            Ver na Escala <ChevronRight size={10} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-10 gap-4">
                  <h2 className="text-2xl sm:text-3xl font-serif">Administração</h2>
                  <div className="flex items-center gap-4">
                    <button 
                      onClick={() => {
                      setEditingMissionId(null);
                      setNewMissionData({ name: '', description: '' });
                      setIsMissionModalOpen(true);
                    }}
                    className="w-full sm:w-auto bg-[#9A6F08] text-white px-6 py-3 rounded-full flex items-center justify-center gap-2 hover:bg-[#7F5A05] transition-colors"
                  >
                    <Plus size={20} /> Nova Missão
                  </button>
                </div>
              </div>

                <div className="space-y-6">
                  {missions.map(mission => (
                    <div key={mission.id} className="bg-white rounded-[24px] sm:rounded-[32px] p-6 sm:p-8 border border-[#E9DDBE] shadow-sm">
                      <div className="flex flex-col sm:flex-row justify-between items-start gap-6 mb-6">
                        <div className="flex-1">
                          <h3 className="text-xl font-serif font-bold">{mission.name}</h3>
                          <p className="text-[#9A6F08] text-sm">{mission.description}</p>
                          <div className="mt-4 flex flex-wrap gap-2">
                            {mission.responsibleIds?.map(rid => {
                              const r = allUsers.find(u => u.uid === rid);
                              return (
                                <span key={rid} className="bg-[#FBF6E9] text-[#9A6F08] px-3 py-1 rounded-full text-[10px] sm:text-xs font-medium flex items-center gap-2">
                                  {r?.displayName || 'Carregando...'}
                                  <button 
                                    onClick={() => removeResponsible(mission.id, rid)}
                                    className="hover:text-red-500 transition-colors"
                                    title="Remover Responsável"
                                  >
                                    <X size={12} />
                                  </button>
                                </span>
                              );
                            })}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                          <select 
                            onChange={(e) => nominateResponsible(mission.id, e.target.value)}
                            className="flex-1 sm:flex-none bg-[#FBF6E9] text-[#9A6F08] text-xs px-3 py-2 rounded-full border-none focus:ring-0"
                            defaultValue=""
                          >
                            <option value="" disabled>Nomear Responsável</option>
                            {allUsers.filter(u => !(mission.responsibleIds?.includes(u.uid) ?? false)).map(u => (
                              <option key={u.uid} value={u.uid}>{u.displayName}</option>
                            ))}
                          </select>
                          <div className="flex gap-2">
                            <button 
                              onClick={() => {
                                setEditingMissionId(mission.id);
                                setNewMissionData({ name: mission.name, description: mission.description });
                                setIsMissionModalOpen(true);
                              }}
                              className="p-2 text-[#9A6F08] hover:bg-[#FBF6E9] rounded-full transition-colors"
                              title="Editar Missão"
                            >
                              <Edit size={20} />
                            </button>
                            <button 
                              onClick={() => {
                                setSelectedMission(mission);
                                setEditingSlotId(null);
                                setNewSlotData({ 
                                  name: '',
                                  startDate: format(new Date(), 'yyyy-MM-dd'), 
                                  startTime: '08:00', 
                                  endDate: format(new Date(), 'yyyy-MM-dd'),
                                  endTime: '09:00',
                                  isMass: false,
                                  isCancelled: false,
                                  isWeekly: false,
                                  isPerpetual: false,
                                  applyToFuture: false,
                                  makePerpetual: false,
                                  selectedDays: [],
                                  weeklyParticipants: []
                                });
                                setIsSlotModalOpen(true);
                              }}
                              className="p-2 text-[#9A6F08] hover:bg-[#FBF6E9] rounded-full transition-colors"
                              title="Nova Adoração"
                            >
                              <Plus size={20} />
                            </button>
                            <button 
                              onClick={() => deleteMission(mission.id)}
                              className="p-2 text-red-500 hover:bg-red-50 rounded-full transition-colors"
                              title="Excluir Missão"
                            >
                              <Trash2 size={20} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {view === 'members' && selectedMission && (
              <motion.div 
                key="members"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
              >
                <div className="flex items-center justify-between mb-10">
                  <div>
                    <h2 className="text-3xl font-serif">Acolhimento de Membros</h2>
                    <p className="text-[#9A6F08] text-sm italic">{selectedMission.name}</p>
                  </div>
                </div>

                <div className="space-y-4">
                  {missionMembers.length === 0 ? (
                    <div className="bg-white rounded-[32px] p-12 text-center border border-[#E9DDBE]">
                      <Users className="w-12 h-12 text-[#9A6F08] mx-auto mb-4 opacity-20" />
                      <p className="text-[#9A6F08] font-serif italic">Nenhum membro inscrito nesta missão ainda.</p>
                    </div>
                  ) : (
                    missionMembers.map(member => (
                      <div key={member.uid} className="bg-white rounded-2xl p-6 border border-[#E9DDBE] shadow-sm flex items-center justify-between">
                        <div className="flex items-center gap-4">
                          <img referrerPolicy="no-referrer" 
                            src={member.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(member.displayName || 'U')}&background=9A6F08&color=fff`} 
                            className="w-12 h-12 rounded-full border-2 border-[#9A6F08] object-cover" 
                            alt={member.displayName} 
                          />
                          <div>
                            <h4 className="font-bold">{member.displayName}</h4>
                            <p className="text-[#9A6F08] text-sm">{member.email}</p>
                            <p className="text-[#9A6F08] text-xs font-mono">{member.phone}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          {member.status === 'pending' ? (
                            <button 
                              onClick={() => approveMember(member.uid)}
                              className="bg-[#9A6F08] text-white px-6 py-2 rounded-full text-sm font-medium hover:bg-[#7F5A05] transition-all flex items-center gap-2"
                            >
                              <CheckCircle2 size={16} /> Acolher
                            </button>
                          ) : (
                            <span className="text-green-600 flex items-center gap-2 text-sm font-bold">
                              <CheckCircle2 size={16} /> Acolhido
                            </span>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* Modals */}
      <AnimatePresence>
        {isMissionModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMissionModalOpen(false)}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative bg-white rounded-[32px] p-10 w-full max-w-md shadow-2xl"
            >
              <h3 className="text-2xl font-serif mb-6">{editingMissionId ? 'Editar Missão' : 'Nova Missão'}</h3>
              <div className="space-y-6">
                <div>
                  <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Nome</label>
                  <input 
                    value={newMissionData.name || ''}
                    onChange={e => setNewMissionData(prev => ({ ...prev, name: e.target.value }))}
                    className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors"
                    placeholder="Ex: Adoração Perpétua"
                  />
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Descrição</label>
                  <textarea 
                    value={newMissionData.description || ''}
                    onChange={e => setNewMissionData(prev => ({ ...prev, description: e.target.value }))}
                    className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors resize-none"
                    placeholder="Breve descrição da missão..."
                    rows={3}
                  />
                </div>
                <div className="flex gap-4 pt-4">
                  <button 
                    onClick={() => setIsMissionModalOpen(false)}
                    className="flex-1 py-3 rounded-full border-2 border-[#9A6F08] text-[#9A6F08] font-medium hover:bg-[#FBF6E9] transition-colors"
                  >
                    Cancelar
                  </button>
                    <button 
                      disabled={isSubmitting}
                      onClick={async () => {
                        if (newMissionData.name) {
                          if (editingMissionId) {
                            await updateMission(editingMissionId, newMissionData.name, newMissionData.description);
                          } else {
                            await createMission(newMissionData.name, newMissionData.description);
                          }
                          setIsMissionModalOpen(false);
                          setNewMissionData({ name: '', description: '' });
                        }
                      }}
                      className="flex-1 py-3 rounded-full bg-[#9A6F08] text-white font-medium hover:bg-[#7F5A05] transition-colors disabled:opacity-50"
                    >
                      {isSubmitting ? 'Processando...' : (editingMissionId ? 'Salvar' : 'Criar')}
                    </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}

        {isGroupEditModalOpen && (() => {
          const groupSlots = slots.filter(s => (s.name || 'Adoração Sem Nome') === originalGroupName);
          const isMultiSlot = groupSlots.length > 1;
          const firstSlot = groupSlots[0];
          const allSameTime = isMultiSlot && firstSlot && groupSlots.every(s => format(toJSDate(s.startTime), 'HH:mm') === format(toJSDate(firstSlot.startTime), 'HH:mm'));
          const isPerpetualLike = isMultiSlot && !allSameTime;

          return (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsGroupEditModalOpen(false)}
                className="absolute inset-0 bg-black/40 backdrop-blur-sm"
              />
              <motion.div 
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="relative bg-white rounded-[32px] p-10 w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto"
              >
                <h3 className="text-2xl font-serif mb-6">Editar Adoração</h3>
                <div className="text-sm text-[#9A6F08] mb-6 space-y-2">
                  <p>Você está editando a adoração <strong>{originalGroupName}</strong>.</p>
                  {isMultiSlot && (
                    <div className={cn(
                      "p-3 rounded-xl border text-xs font-medium",
                      isPerpetualLike ? "bg-amber-50 border-amber-200 text-amber-700" : "bg-blue-50 border-blue-200 text-blue-700"
                    )}>
                      {isPerpetualLike ? (
                        <>
                          <AlertTriangle className="inline-block mr-1 mb-0.5" size={14} />
                          Esta adoração possui horários variados (ex: escala perpétua). 
                          <strong> Apenas o NOME será alterado</strong> para preservar a escala.
                        </>
                      ) : (
                        <>
                          <Clock className="inline-block mr-1 mb-0.5" size={14} />
                          Esta adoração ocorre em múltiplos dias no mesmo horário. 
                          Alterar o horário aqui atualizará <strong>todos os dias</strong>.
                        </>
                      )}
                    </div>
                  )}
                </div>
                <div className="space-y-6">
                  <div>
                    <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Nome</label>
                    <input 
                      value={groupEditName || ''}
                      onChange={e => setGroupEditName(e.target.value)}
                      className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors"
                      placeholder="Ex: Adoração ao Santíssimo"
                    />
                  </div>

                  <div className={cn("space-y-6", (isPerpetualLike && groupEditIsPerpetual) && "opacity-40 pointer-events-none")}>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">
                          {isMultiSlot && groupEditIsPerpetual ? 'Hora Início' : 'Data Início'}
                        </label>
                        {isMultiSlot && groupEditIsPerpetual ? (
                          <div className="py-2 border-b-2 border-gray-200 text-gray-400 text-sm italic">Múltiplas Datas</div>
                        ) : (
                          <input 
                            type="date"
                            value={groupEditStartDate || ''}
                            onChange={e => setGroupEditStartDate(e.target.value)}
                            className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors"
                          />
                        )}
                      </div>
                      <div>
                        <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Hora Início</label>
                        <input 
                          type="time"
                          value={groupEditStartTime || ''}
                          onChange={e => setGroupEditStartTime(e.target.value)}
                          className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-3 mb-2">
                      <input 
                        type="checkbox" 
                        id="groupEditIsPerpetual"
                        checked={groupEditIsPerpetual}
                        onChange={e => setGroupEditIsPerpetual(e.target.checked)}
                        className="w-4 h-4 rounded border-[#9A6F08] text-[#9A6F08] focus:ring-[#9A6F08]"
                      />
                      <label htmlFor="groupEditIsPerpetual" className="text-sm text-[#9A6F08] font-bold">Adoração Perpétua</label>
                    </div>

                    {!groupEditIsPerpetual && (
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">
                            {isMultiSlot && groupEditIsPerpetual ? 'Hora Fim' : 'Data Fim'}
                          </label>
                          {isMultiSlot && groupEditIsPerpetual ? (
                            <div className="py-2 border-b-2 border-gray-200 text-gray-400 text-sm italic">Múltiplas Datas</div>
                          ) : (
                            <input 
                              type="date"
                              value={groupEditEndDate || ''}
                              onChange={e => setGroupEditEndDate(e.target.value)}
                              className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors"
                            />
                          )}
                        </div>
                        <div>
                          <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Hora Fim</label>
                          <input 
                            type="time"
                            value={groupEditEndTime || ''}
                            onChange={e => setGroupEditEndTime(e.target.value)}
                            className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex gap-4 pt-4">
                    <button 
                      onClick={() => setIsGroupEditModalOpen(false)}
                      className="flex-1 py-3 rounded-full border-2 border-[#9A6F08] text-[#9A6F08] font-medium hover:bg-[#FBF6E9] transition-colors"
                    >
                      Cancelar
                    </button>
                    <button 
                      onClick={async () => {
                        if (groupEditName && selectedMission) {
                          await updateSlotGroup(
                            selectedMission.id, 
                            originalGroupName, 
                            groupEditName,
                            groupEditStartDate,
                            groupEditStartTime,
                            groupEditEndDate,
                            groupEditEndTime,
                            groupEditIsPerpetual
                          );
                          setIsGroupEditModalOpen(false);
                        }
                      }}
                      className="flex-1 py-3 rounded-full bg-[#9A6F08] text-white font-medium hover:bg-[#7F5A05] transition-colors"
                    >
                      Salvar
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>
          );
        })()}

        {isDeleteConfirmOpen && groupToDelete && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsDeleteConfirmOpen(false)}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative bg-white rounded-[32px] p-10 w-full max-w-md shadow-2xl"
            >
              <h3 className="text-2xl font-serif mb-4">Excluir Adoração</h3>
              <p className="text-sm text-[#9A6F08] mb-8">
                Tem certeza que deseja excluir todos os <strong>{slots.filter(s => (s.name || 'Adoração Sem Nome') === groupToDelete).length}</strong> horários do grupo <strong>{groupToDelete}</strong>?
                <br /><br />
                Esta ação não pode ser desfeita.
              </p>
              <div className="flex gap-4">
                <button 
                  onClick={() => setIsDeleteConfirmOpen(false)}
                  className="flex-1 py-3 rounded-full border-2 border-[#9A6F08] text-[#9A6F08] font-medium hover:bg-[#FBF6E9] transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  onClick={async () => {
                    if (selectedMission && groupToDelete) {
                      await deleteSlotGroup(selectedMission.id, groupToDelete);
                      setIsDeleteConfirmOpen(false);
                      setGroupToDelete(null);
                    }
                  }}
                  className="flex-1 py-3 rounded-full bg-red-500 text-white font-medium hover:bg-red-600 transition-colors"
                >
                  Excluir
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {isSingleDeleteConfirmOpen && slotToDelete && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsSingleDeleteConfirmOpen(false)}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative bg-white rounded-[32px] p-10 w-full max-w-md shadow-2xl"
            >
              <h3 className="text-2xl font-serif mb-4">Excluir Horário</h3>
              <p className="text-sm text-[#9A6F08] mb-8">
                Tem certeza que deseja excluir este horário?
                <br /><br />
                Esta ação não pode ser desfeita.
              </p>
              <div className="flex gap-4">
                <button 
                  onClick={() => setIsSingleDeleteConfirmOpen(false)}
                  className="flex-1 py-3 rounded-full border-2 border-[#9A6F08] text-[#9A6F08] font-medium hover:bg-[#FBF6E9] transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  onClick={confirmDeleteSlot}
                  className="flex-1 py-3 rounded-full bg-red-500 text-white font-medium hover:bg-red-600 transition-colors"
                >
                  Excluir
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {isRecurringConfirmOpen && recurringAction && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="bg-white rounded-[32px] p-8 w-full max-w-sm shadow-2xl text-center"
            >
              <div className="w-16 h-16 bg-[#9A6F08]/10 rounded-full flex items-center justify-center mx-auto mb-6">
                <Calendar className="text-[#9A6F08]" size={32} />
              </div>
              <h3 className="text-xl font-serif font-bold mb-4">Horário Recorrente</h3>
              <p className="text-[#9A6F08] text-sm mb-8">
                Este horário faz parte de uma série semanal. Deseja aplicar esta ação apenas a este horário ou a todos os próximos horários desta série?
              </p>
              <div className="space-y-3">
                <button 
                  onClick={async () => {
                    if (!supabase) return;
                    const { type, slot, updates, userIdToLeave } = recurringAction;
                    if (type === 'update') await updateSlot(selectedMission!.id, slot.id, updates, true);
                    if (type === 'delete') {
                      const slotDate = toJSDate(slot.startTime);
                      const slotDay = slotDate.getDay();
                      const slotTime = format(slotDate, 'HH:mm');

                      const futureSlots = slots.filter(s => {
                        if (s.seriesId !== slot.seriesId) return false;
                        if (toJSDate(s.startTime) < slotDate) return false;
                        
                        if (slot.type === 'weekly') {
                          const sDate = toJSDate(s.startTime);
                          return sDate.getDay() === slotDay && format(sDate, 'HH:mm') === slotTime;
                        }
                        
                        return true;
                      });
                      
                      const ids = futureSlots.map(fs => fs.id);
                      const { error } = await supabase.from('adoration_slots').delete().in('id', ids);
                      if (error) {
                        toast.error('Erro ao excluir horários.');
                        return;
                      }
                      toast.success('Todos os horários futuros excluídos!');
                    }
                    if (type === 'join') await joinSlot(slot, selectedMission!.id, true);
                    if (type === 'leave') await leaveSlot(slot, selectedMission!.id, true, userIdToLeave);
                    setIsRecurringConfirmOpen(false);
                    setRecurringAction(null);
                  }}
                  className="w-full py-3 rounded-full bg-[#9A6F08] text-white font-medium hover:bg-[#7F5A05] transition-colors"
                >
                  Todos os próximos
                </button>
                <button 
                  onClick={async () => {
                    if (!supabase) return;
                    const { type, slot, updates, userIdToLeave } = recurringAction;
                    if (type === 'update') await updateSlot(selectedMission!.id, slot.id, updates, false);
                    if (type === 'delete') {
                      const { error } = await supabase.from('adoration_slots').delete().eq('id', slot.id);
                      if (error) {
                        toast.error('Erro ao excluir horário.');
                        return;
                      }
                      toast.success('Horário excluído!');
                    }
                    if (type === 'join') await joinSlot(slot, selectedMission!.id, false);
                    if (type === 'leave') await leaveSlot(slot, selectedMission!.id, false, userIdToLeave);
                    setIsRecurringConfirmOpen(false);
                    setRecurringAction(null);
                  }}
                  className="w-full py-3 rounded-full border-2 border-[#9A6F08] text-[#9A6F08] font-medium hover:bg-[#FBF6E9] transition-colors"
                >
                  Apenas este
                </button>
                <button 
                  onClick={() => {
                    setIsRecurringConfirmOpen(false);
                    setRecurringAction(null);
                  }}
                  className="w-full py-2 text-sm text-gray-500 hover:text-gray-700"
                >
                  Cancelar
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {isSlotModalOpen && selectedMission && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsSlotModalOpen(false)}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative bg-white rounded-[32px] p-10 w-full max-w-md shadow-2xl overflow-y-auto max-h-[90vh]"
            >
              <h3 className="text-2xl font-serif mb-2">{editingSlotId ? 'Editar Adoração' : 'Nova Adoração'}</h3>
              <p className="text-[#9A6F08] text-sm mb-6 italic">{selectedMission.name}</p>
              <div className="space-y-6">
                <div>
                  <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Nome da Adoração</label>
                  <input 
                    type="text"
                    value={newSlotData.name || ''}
                    onChange={e => setNewSlotData(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="Ex: Adoração ao Santíssimo"
                    className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors"
                  />
                </div>

                <div className="flex flex-col gap-3 mb-2">
                  <div className="flex items-center gap-3">
                    <input 
                      type="checkbox" 
                      id="isWeekly"
                      checked={newSlotData.isWeekly}
                      onChange={e => setNewSlotData(prev => ({ ...prev, isWeekly: e.target.checked, isPerpetual: false }))}
                      className="w-4 h-4 rounded border-[#9A6F08] text-[#9A6F08] focus:ring-[#9A6F08]"
                    />
                    <label htmlFor="isWeekly" className="text-sm text-[#9A6F08] font-bold">Adoração Semanal (Auto-gerada)</label>
                  </div>
                  <div className="flex items-center gap-3">
                    <input 
                      type="checkbox" 
                      id="isPerpetual"
                      checked={newSlotData.isPerpetual}
                      onChange={e => setNewSlotData(prev => ({ ...prev, isPerpetual: e.target.checked, isWeekly: false }))}
                      className="w-4 h-4 rounded border-[#9A6F08] text-[#9A6F08] focus:ring-[#9A6F08]"
                    />
                    <label htmlFor="isPerpetual" className="text-sm text-[#9A6F08] font-bold">Adoração Perpétua (24h - Auto-gerada)</label>
                  </div>
                </div>

                {newSlotData.isWeekly && !editingSlotId ? (
                  <div className="space-y-4">
                    <div className="bg-amber-50 p-4 rounded-2xl border border-amber-200 mb-4">
                      <p className="text-xs text-amber-800 font-medium leading-relaxed">
                        <AlertCircle className="inline-block mr-1 mb-0.5" size={14} />
                        <strong>Atenção:</strong> A escala semanal será gerada automaticamente para os próximos 30 dias com base nos dias e horários selecionados.
                      </p>
                    </div>
                    <div>
                      <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-3">Dias da Semana</label>
                      <div className="flex flex-wrap gap-2">
                        {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((day, i) => (
                          <button
                            key={i}
                            onClick={() => {
                              setNewSlotData(prev => ({
                                ...prev,
                                selectedDays: prev.selectedDays.includes(i)
                                  ? prev.selectedDays.filter(d => d !== i)
                                  : [...prev.selectedDays, i]
                              }));
                            }}
                            className={`w-8 h-8 rounded-full text-xs font-bold transition-colors ${
                              newSlotData.selectedDays.includes(i)
                                ? 'bg-[#9A6F08] text-white'
                                : 'bg-[#FBF6E9] text-[#9A6F08] border border-[#9A6F08]/20'
                            }`}
                          >
                            {day}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Hora Início</label>
                        <input 
                          type="time"
                          value={newSlotData.startTime || ''}
                          onChange={e => setNewSlotData(prev => ({ ...prev, startTime: e.target.value }))}
                          className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Hora Fim</label>
                        <input 
                          type="time"
                          value={newSlotData.endTime || ''}
                          onChange={e => setNewSlotData(prev => ({ ...prev, endTime: e.target.value }))}
                          className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors"
                        />
                      </div>
                    </div>
                    <p className="text-[10px] text-[#9A6F08] mt-2 italic">Isso criará horários recorrentes para os próximos 3 meses nos dias selecionados.</p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Data Início</label>
                        <input 
                          type="date"
                          value={newSlotData.startDate || ''}
                          onChange={e => setNewSlotData(prev => ({ ...prev, startDate: e.target.value }))}
                          className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Hora Início</label>
                        <input 
                          type="time"
                          value={newSlotData.startTime || ''}
                          onChange={e => setNewSlotData(prev => ({ ...prev, startTime: e.target.value }))}
                          className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors"
                        />
                      </div>
                    </div>

                    {!newSlotData.isWeekly && (!newSlotData.isPerpetual || !!editingSlotId) && (
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Data Fim</label>
                          <input 
                            type="date"
                            value={newSlotData.endDate || ''}
                            onChange={e => setNewSlotData(prev => ({ ...prev, endDate: e.target.value }))}
                            className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors"
                          />
                        </div>
                        <div>
                          <label className="block text-xs uppercase tracking-widest text-[#9A6F08] font-bold mb-2">Hora Fim</label>
                          <input 
                            type="time"
                            value={newSlotData.endTime || ''}
                            onChange={e => setNewSlotData(prev => ({ ...prev, endTime: e.target.value }))}
                            className="w-full border-b-2 border-[#9A6F08] py-2 focus:outline-none focus:border-[#2A2112] transition-colors"
                          />
                        </div>
                      </div>
                    )}

                    {newSlotData.isPerpetual && !editingSlotId && (
                      <div className="bg-amber-50 p-4 rounded-2xl border border-amber-200">
                        <p className="text-xs text-amber-800 font-medium leading-relaxed">
                          <AlertTriangle className="inline-block mr-1 mb-0.5" size={14} />
                          <strong>Atenção:</strong> A adoração perpétua criará horários de 1 hora para cada hora do dia, e será mantida automaticamente para os próximos 30 dias.
                        </p>
                      </div>
                    )}

                    {editingSlotId && (
                      <div className="bg-[#FBF6E9] p-6 rounded-3xl space-y-4 mt-6">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-white rounded-2xl flex items-center justify-center text-[#9A6F08] shadow-sm">
                              <RefreshCw size={20} />
                            </div>
                            <div>
                              <p className="text-sm font-bold text-[#9A6F08]">Aplicar a Futuros</p>
                              <p className="text-[10px] text-[#9A6F08] opacity-60 italic">Atualizar todos os horários desta série</p>
                            </div>
                          </div>
                          <button 
                            type="button"
                            onClick={() => {
                              setNewSlotData({
                                ...newSlotData,
                                applyToFuture: !newSlotData.applyToFuture,
                                makePerpetual: false
                              });
                            }}
                            className={cn(
                              "w-12 h-6 rounded-full transition-all relative",
                              newSlotData.applyToFuture ? "bg-[#9A6F08]" : "bg-gray-300"
                            )}
                          >
                            <div className={cn(
                              "absolute top-1 w-4 h-4 bg-white rounded-full transition-all",
                              newSlotData.applyToFuture ? "right-1" : "left-1"
                            )} />
                          </button>
                        </div>

                        {!newSlotData.isPerpetual && !newSlotData.isWeekly && !slots.find(s => s.id === editingSlotId)?.seriesId && (
                          <div className="flex items-center justify-between pt-4 border-t border-[#9A6F08]/10">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 bg-white rounded-2xl flex items-center justify-center text-[#9A6F08] shadow-sm">
                                <PlusCircle size={20} />
                              </div>
                              <div>
                                <p className="text-sm font-bold text-[#9A6F08]">Tornar Perpétua (Auto-gerada)</p>
                                <p className="text-[10px] text-[#9A6F08] opacity-60 italic">Converter em série automática de 30 dias</p>
                              </div>
                            </div>
                            <button 
                              type="button"
                              onClick={() => {
                                setNewSlotData({
                                  ...newSlotData,
                                  makePerpetual: !newSlotData.makePerpetual,
                                  applyToFuture: false
                                });
                              }}
                              className={cn(
                                "w-12 h-6 rounded-full transition-all relative",
                                newSlotData.makePerpetual ? "bg-[#9A6F08]" : "bg-gray-300"
                              )}
                            >
                              <div className={cn(
                                "absolute top-1 w-4 h-4 bg-white rounded-full transition-all",
                                newSlotData.makePerpetual ? "right-1" : "left-1"
                              )} />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}

                <div className="flex gap-4 pt-4">
                  <button 
                    onClick={() => setIsSlotModalOpen(false)}
                    className="flex-1 py-3 rounded-full border-2 border-[#9A6F08] text-[#9A6F08] font-medium hover:bg-[#FBF6E9] transition-colors"
                  >
                    Cancelar
                  </button>
                  <button 
                    onClick={async () => {
                      if (!selectedMission) return;
                      if (!newSlotData.name) {
                        toast.error('Por favor, dê um nome para a adoração.');
                        return;
                      }

                      if (editingSlotId) {
                        const start = new Date(`${newSlotData.startDate}T${newSlotData.startTime}`);
                        let end = null;
                        if (!newSlotData.isWeekly) {
                          end = new Date(`${newSlotData.endDate}T${newSlotData.endTime}`);
                        }

                        await updateSlot(selectedMission.id, editingSlotId, {
                          name: newSlotData.name,
                          startTime: start,
                          endTime: end,
                          isMass: newSlotData.isMass,
                          isCancelled: newSlotData.isCancelled
                        }, newSlotData.applyToFuture, newSlotData.makePerpetual);
                        setIsSlotModalOpen(false);
                        return;
                      }

                      if (newSlotData.isPerpetual) {
                        await createPerpetualSlots(
                          selectedMission.id, 
                          newSlotData.name, 
                          newSlotData.startDate, 
                          newSlotData.startTime
                        );
                        setIsSlotModalOpen(false);
                        return;
                      }

                      if (newSlotData.isWeekly) {
                        if (newSlotData.selectedDays.length === 0) {
                          toast.error('Selecione pelo menos um dia da semana.');
                          return;
                        }
                        await createWeeklySlots(
                          selectedMission.id, 
                          newSlotData.name, 
                          newSlotData.startTime,
                          newSlotData.endTime,
                          newSlotData.selectedDays,
                          newSlotData.weeklyParticipants
                        );
                        setIsSlotModalOpen(false);
                        setNewSlotData(prev => ({ ...prev, name: '', isMass: false, isCancelled: false, isWeekly: false, selectedDays: [], weeklyParticipants: [] }));
                      } else {
                        const start = new Date(`${newSlotData.startDate}T${newSlotData.startTime}`);
                        const end = new Date(`${newSlotData.endDate}T${newSlotData.endTime}`);
                        
                        if (!isNaN(start.getTime()) && !isNaN(end.getTime())) {
                          await createSlot(selectedMission.id, newSlotData.name, start, end, newSlotData.isMass, newSlotData.isCancelled);
                          setIsSlotModalOpen(false);
                          setNewSlotData(prev => ({ ...prev, name: '', isMass: false, isCancelled: false, isWeekly: false }));
                        } else {
                          toast.error('Por favor, preencha as das e horários corretamente.');
                        }
                      }
                    }}
                    className="flex-1 py-3 rounded-full bg-[#9A6F08] text-white font-medium hover:bg-[#7F5A05] transition-colors"
                  >
                    {editingSlotId ? 'Salvar Alterações' : (newSlotData.isWeekly ? 'Criar Escala Semanal' : 'Adicionar')}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}

      </AnimatePresence>

      {/* Participant Details Modal */}
      <AnimatePresence>
        {selectedParticipant && (() => {
          const { participant, slot } = selectedParticipant;
          // Look up current user info for admin/responsible/members
          const currentUserInfo = allUsers.find(u => u.uid === participant.uid) || missionMembers.find(u => u.uid === participant.uid);
          const displayInfo = currentUserInfo || participant;
          
          const targetMissionId = (slot as any).missionId || selectedMission?.id;
          const mission = missions.find(m => m.id === targetMissionId);
          const isResponsibleForThisMission = mission?.responsibleIds?.includes(user?.id || '');
          const canRemove = isAdmin || isResponsibleForThisMission;

          return (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm overflow-y-auto">
              <motion.div 
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="bg-white rounded-[32px] w-full max-w-md overflow-hidden shadow-2xl my-auto"
              >
                <div className="bg-[#9A6F08] p-8 text-white relative">
                  <button 
                    onClick={() => setSelectedParticipant(null)}
                    className="absolute top-6 right-6 p-2 hover:bg-white/10 rounded-full transition-colors"
                  >
                    <X size={20} />
                  </button>
                  <div className="flex flex-col items-center text-center">
                    <div className="w-24 h-24 bg-white/20 rounded-full flex items-center justify-center text-3xl font-serif font-bold mb-4 border-4 border-white/30 overflow-hidden">
                      {displayInfo.photoURL ? (
                        <img referrerPolicy="no-referrer" src={displayInfo.photoURL} className="w-full h-full object-cover" alt={displayInfo.displayName} />
                      ) : (
                        displayInfo.displayName.charAt(0)
                      )}
                    </div>
                    <h3 className="text-2xl font-serif font-bold">{displayInfo.displayName}</h3>
                    {displayInfo.fullName && displayInfo.fullName !== displayInfo.displayName && (
                      <p className="text-white/60 text-xs mt-1">{displayInfo.fullName}</p>
                    )}
                    <p className="text-white/70 text-sm mt-1">{displayInfo.engagement || 'Visitante'}</p>
                  </div>
                </div>
                
                <div className="p-8 space-y-6">
                  <div className="grid grid-cols-2 gap-6">
                    <div className="space-y-1">
                      <p className="text-[10px] uppercase tracking-widest text-[#9A6F08] font-bold opacity-60">Telefone</p>
                      <div className="flex items-center gap-2 text-[#2A2112]">
                        <Phone size={14} className="text-[#9A6F08]" />
                        <span className="font-medium">{displayInfo.phone || 'Não informado'}</span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <p className="text-[10px] uppercase tracking-widest text-[#9A6F08] font-bold opacity-60">Nível Formativo</p>
                      <div className="flex items-center gap-2 text-[#2A2112]">
                        <Shield size={14} className="text-[#9A6F08]" />
                        <span className="font-medium">{displayInfo.formativeLevel || 'N/A'}</span>
                      </div>
                    </div>
                  </div>
                  
                  <div className="pt-4 space-y-3">
                    {canRemove && participant.uid !== user?.id && (
                      <button 
                        onClick={() => {
                          if (slot.seriesId && slot.type === 'weekly') {
                            setRecurringAction({ type: 'leave', slot, userIdToLeave: participant.uid });
                            setIsRecurringConfirmOpen(true);
                          } else {
                            leaveSlot(slot, targetMissionId, false, participant.uid);
                          }
                          setSelectedParticipant(null);
                        }}
                        className="w-full bg-red-50 text-red-700 py-4 rounded-full font-bold hover:bg-red-100 transition-colors flex items-center justify-center gap-2"
                      >
                        <Trash2 size={18} />
                        Remover da Escala
                      </button>
                    )}
                    <button 
                      onClick={() => setSelectedParticipant(null)}
                      className="w-full bg-[#FBF6E9] text-[#9A6F08] py-4 rounded-full font-bold hover:bg-[#E9DDBE] transition-colors"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>
    </div>
    </>
  );
}

const SidebarItem: React.FC<{ icon: React.ReactNode, label: string, active?: boolean, onClick: () => void, badge?: number }> = ({ icon, label, active, onClick, badge }) => {
  return (
    <button 
      onClick={onClick}
      className={cn(
        "w-full flex items-center justify-between px-4 py-3 rounded-2xl transition-all duration-200",
        active 
          ? "bg-[#9A6F08] text-white shadow-lg shadow-[#9A6F08]/20" 
          : "text-[#9A6F08] hover:bg-[#FBF6E9]"
      )}
    >
      <div className="flex items-center gap-4">
        {icon}
        <span className="font-medium">{label}</span>
      </div>
      {badge !== undefined && badge > 0 && (
        <span className={cn(
          "px-2 py-0.5 rounded-full text-[10px] font-bold",
          active ? "bg-white text-[#9A6F08]" : "bg-red-500 text-white"
        )}>
          {badge}
        </span>
      )}
    </button>
  );
}

const MissionCard: React.FC<{ mission: Mission, onClick: () => void, onShare?: () => void, onAddSlot?: () => void }> = ({ mission, onClick, onShare, onAddSlot }) => {
  return (
    <motion.div 
      whileHover={{ y: -4 }}
      onClick={onClick}
      className="bg-white rounded-[32px] p-8 text-left border border-[#E9DDBE] shadow-sm hover:shadow-md transition-all group relative cursor-pointer"
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <div className="flex justify-between items-center mb-4">
        <div className="w-12 h-12 bg-[#FBF6E9] rounded-2xl flex items-center justify-center text-[#9A6F08] group-hover:bg-[#9A6F08] group-hover:text-white transition-colors">
          <Users size={24} />
        </div>
        <div className="flex items-center gap-2">
          {onAddSlot && (
            <button 
              onClick={(e) => {
                e.stopPropagation();
                onAddSlot();
              }}
              className="p-2 text-[#9A6F08] hover:bg-[#9A6F08] hover:text-white rounded-full transition-colors border border-[#E9DDBE]"
              title="Adicionar Horário"
            >
              <Plus size={18} />
            </button>
          )}
          {onShare && (
            <button 
              onClick={(e) => {
                e.stopPropagation();
                onShare();
              }}
              className="p-2 text-[#9A6F08] hover:bg-[#FBF6E9] rounded-full transition-colors"
              title="Compartilhar Missão"
            >
              <Share2 size={18} />
            </button>
          )}
          <ChevronRight className="text-[#E9DDBE] group-hover:text-[#9A6F08] transition-colors" />
        </div>
      </div>
      <h3 className="text-xl font-serif font-bold mb-2">{mission.name}</h3>
      <p className="text-[#9A6F08] text-sm line-clamp-2 italic">{mission.description}</p>
    </motion.div>
  );
}

const SlotCard: React.FC<{ 
  slot: ScheduleSlot, 
  userId: string, 
  onJoin: () => void, 
  onLeave: () => void,
  isAdmin: boolean,
  isResponsible: boolean,
  onEdit: () => void,
  onToggleStatus: (updates: Partial<ScheduleSlot>) => void,
  onParticipantClick: (participant: Participant, slot: ScheduleSlot) => void,
  showMissionName?: boolean,
  missionMembers?: UserProfile[],
  allUsers?: UserProfile[]
}> = ({ slot, userId, onJoin, onLeave, isAdmin, isResponsible, onEdit, onToggleStatus, onParticipantClick, showMissionName, missionMembers = [], allUsers = [] }) => {
  const isParticipating = slot.participants.some(p => p.uid === userId);
  const startTime = toJSDate(slot.startTime);
  const endTime = slot.endTime ? toJSDate(slot.endTime) : undefined;

  const getLatestInfo = (p: Participant) => {
    // Priority: allUsers (admin) > missionMembers (members) > slot participant data
    const latest = allUsers.find(u => u.uid === p.uid) || missionMembers.find(m => m.uid === p.uid);
    if (latest) {
      return {
        ...p,
        displayName: latest.displayName,
        fullName: latest.fullName || p.fullName,
        phone: latest.phone || p.phone,
        engagement: latest.engagement || p.engagement,
        formativeLevel: latest.formativeLevel || p.formativeLevel,
        photoURL: latest.photoURL || p.photoURL
      };
    }
    return p;
  };

  const latestParticipants = slot.participants.map(getLatestInfo);

  return (
    <div className={cn(
      "bg-white rounded-2xl p-3 border border-[#E9DDBE] shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:shadow-md transition-all",
      slot.isCancelled && "opacity-60 bg-gray-50",
      slot.isMass && "border-l-4 border-l-[#9A6F08]"
    )}>
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6 flex-1">
        <div className="flex flex-col gap-0.5 min-w-[140px]">
          <div className="flex items-center gap-2 text-[#9A6F08]">
            <Clock size={16} />
            <span className="text-base font-serif font-bold">
              <span className="capitalize">{format(startTime, 'EEE, dd/MM', { locale: ptBR })}</span> - {format(startTime, 'HH:mm')} 
              {endTime ? (
                <>
                  {' - '}
                  {format(endTime, 'HH:mm')}
                  {!isSameDay(startTime, endTime) && (
                    <span className="text-[10px] ml-1 opacity-70">
                      ({format(endTime, 'dd/MM')})
                    </span>
                  )}
                </>
              ) : (
                <span className="text-[10px] ml-1 opacity-70">(Sem fim)</span>
              )}
            </span>
            <div className="flex items-center gap-2 ml-2">
              {latestParticipants.length > 0 ? (
                <div className="flex items-center gap-1.5">
                  <div className="flex -space-x-1.5 overflow-hidden">
                    {latestParticipants.slice(0, 3).map((p) => (
                      <button 
                        key={p.uid} 
                        onClick={() => onParticipantClick(p, slot)}
                        className="h-6 w-6 rounded-full ring-2 ring-white bg-[#9A6F08] flex items-center justify-center text-[8px] text-white font-bold hover:scale-110 transition-transform overflow-hidden"
                        title={p.displayName}
                      >
                        {p.photoURL ? (
                          <img referrerPolicy="no-referrer" src={p.photoURL} className="w-full h-full object-cover" alt={p.displayName} />
                        ) : (
                          p.displayName.charAt(0)
                        )}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-col">
                    <button 
                      onClick={() => onParticipantClick(latestParticipants[0], slot)}
                      className="text-xs font-medium text-[#9A6F08] truncate max-w-[120px] hover:underline text-left"
                    >
                      {latestParticipants[0].displayName}
                      {latestParticipants.length > 1 && ` +${latestParticipants.length - 1}`}
                    </button>
                    {(isAdmin || isResponsible) && latestParticipants[0].phone && (
                      <span className="text-[9px] text-[#9A6F08] opacity-70">{latestParticipants[0].phone}</span>
                    )}
                  </div>
                </div>
              ) : (
                !slot.isCancelled && !slot.isMass && (
                  <span className="text-xs text-[#9A6F08] italic opacity-60 font-medium">Vago</span>
                )
              )}
              {slot.isMass && slot.participants.length === 0 && (
                <span className="text-xs text-[#9A6F08] italic opacity-60 font-medium">Evento Comunitário</span>
              )}
            </div>
          </div>
          <div className="flex flex-col gap-0.5">
            {slot.name && (
              <span className="text-[10px] font-bold text-[#2A2112] opacity-70 truncate max-w-[200px]" title={slot.name}>
                {slot.name}
              </span>
            )}
            {showMissionName && (slot as any).missionId && (
              <span className="text-[9px] font-medium text-[#9A6F08] opacity-60">
                Missão: {(slot as any).missionId}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {slot.isMass && (
              <span className="text-[9px] uppercase tracking-widest font-bold text-[#9A6F08] bg-[#FBF6E9] px-2 py-0.5 rounded w-fit">
                Missa
              </span>
            )}
            {slot.isCancelled && (
              <span className="text-[9px] uppercase tracking-widest font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded w-fit">
                Cancelado
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-t sm:border-t-0 pt-3 sm:pt-0">
        {!slot.isCancelled && !slot.isMass && (
          <>
            {isParticipating && (
              <a 
                href={getGoogleCalendarLink(slot)}
                target="_blank"
                rel="noopener noreferrer"
                className="p-2 bg-[#FBF6E9] text-[#9A6F08] rounded-full hover:bg-[#9A6F08] hover:text-white transition-all shadow-sm"
                title="Adicionar à Agenda"
              >
                <CalendarDays size={16} />
              </a>
            )}
            {isParticipating ? (
              <button 
                onClick={onLeave} 
                className="bg-[#9A6F08] text-white px-4 py-2 rounded-full text-xs font-bold flex items-center gap-2 hover:bg-red-700 transition-colors"
              >
                <CheckCircle2 size={14} /> Sair
              </button>
            ) : (
              <button 
                onClick={onJoin} 
                className="border-2 border-[#9A6F08] text-[#9A6F08] px-4 py-2 rounded-full text-xs font-bold flex items-center gap-2 hover:bg-[#9A6F08] hover:text-white transition-all"
              >
                <Plus size={14} /> Participar
              </button>
            )}
          </>
        )}
        {(isAdmin || isResponsible) && (
          <div className="flex items-center gap-1 border-l border-[#E9DDBE] pl-2 ml-2">
            <button 
              onClick={onEdit}
              className="p-2 rounded-full text-gray-400 hover:bg-gray-100 hover:text-[#9A6F08] transition-all"
              title="Editar Horário"
            >
              <Edit size={18} />
            </button>
            <button 
              onClick={() => onToggleStatus({ isMass: !slot.isMass })} 
              className={cn(
                "p-2 rounded-full transition-all",
                slot.isMass ? "text-[#9A6F08] bg-[#FBF6E9]" : "text-gray-400 hover:bg-gray-100"
              )}
              title={slot.isMass ? "Remover Missa" : "Marcar como Missa"}
            >
              <AlertCircle size={18} />
            </button>
            <button 
              onClick={() => onToggleStatus({ isCancelled: !slot.isCancelled })} 
              className={cn(
                "p-2 rounded-full transition-all",
                slot.isCancelled ? "text-red-600 bg-red-50" : "text-gray-400 hover:bg-gray-100"
              )}
              title={slot.isCancelled ? "Remover Cancelamento" : "Cancelar Horário"}
            >
              <XCircle size={18} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
