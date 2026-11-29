import { useEffect, useState } from 'react';
import { getNotificationPermission, requestAppNotificationPermission } from '@/lib/native/notifications';
import { usePrefsStore } from '../store/prefsStore';

// Permission UI only. Opening or closing preferences must not touch any alarm.
export function useNotifications() {
  const setReminderPrefs = usePrefsStore(s => s.setReminderPrefs);
  const [permission, setPermission] = useState<NotificationPermission>('default');
  useEffect(() => {
    let active = true;
    const check = () => { void getNotificationPermission().then(value => { if (active) setPermission(value); }); };
    check();
    window.addEventListener('focus', check);
    return () => { active = false; window.removeEventListener('focus', check); };
  }, []);
  const enable = async () => {
    const result = await requestAppNotificationPermission();
    setPermission(result);
    setReminderPrefs(result === 'granted');
    return result;
  };
  return { permission, enable, disable: () => setReminderPrefs(false) };
}
