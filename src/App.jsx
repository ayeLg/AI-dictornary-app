import { useState, useEffect, useRef } from 'react';
import { KEYS, lsGet, lsSet } from './lib/storage';
import { setOrKey } from './lib/groq';
import { preloadOrnagai } from './lib/ornagai';
import {
  onAuthStateChange, signInWithGoogle, signOutUser,
  cloudLoad, cloudSave,
} from './lib/supabase';
import OfflineBanner from './components/OfflineBanner';
import ApiKeyModal from './components/ApiKeyModal';
import DictionaryTab from './components/DictionaryTab';
import QuizTab from './components/QuizTab';
import DailyTab from './components/DailyTab';
import ProfileTab from './components/ProfileTab';
import LearnTab, { getLearnDueCount } from './components/LearnTab';
import PracticeTab from './components/PracticeTab';
import ListenTab from './components/ListenTab';

const TODAY = () => new Date().toISOString().slice(0, 10);

export default function App() {
  const [activeTab, setActiveTab]           = useState('dictionary');
  const [apiKey, setApiKey]                 = useState(() => lsGet(KEYS.API, ''));
  const [orKey, setOrKeyState]              = useState(() => lsGet(KEYS.OR_KEY, ''));
  const [showKeyModal, setShowKeyModal]     = useState(false);
  const [saved, setSaved]                   = useState(() => lsGet(KEYS.SAVED, []));
  const [srsData, setSrsData]               = useState(() => lsGet(KEYS.SRS, {}));
  const [streak, setStreak]                 = useState(() => lsGet(KEYS.STREAK, { lastDate: '', count: 0 }));
  const [user, setUser]                     = useState(null);
  const [syncing, setSyncing]               = useState(false);
  const [authReady, setAuthReady]           = useState(false);
  const [pendingSearch, setPendingSearch]   = useState(null);
  const syncTimerRef                        = useRef(null);

  const updateStreak = () => {
    const today = TODAY();
    setStreak(prev => {
      if (prev.lastDate === today) return prev;
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yStr = yesterday.toISOString().slice(0, 10);
      const next = prev.lastDate === yStr
        ? { lastDate: today, count: prev.count + 1 }
        : { lastDate: today, count: 1 };
      lsSet(KEYS.STREAK, next);
      return next;
    });
  };

  // Update streak on mount
  useEffect(() => { updateStreak(); preloadOrnagai(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Auth state listener — sets user state synchronously
  useEffect(() => {
    return onAuthStateChange((u) => {
      console.log('App.jsx onAuthStateChange callback triggered with user:', u ? u.email : 'null');
      setUser(u);
      setAuthReady(true);
    });
  }, []);

  // Decoupled cloud sync triggered by user state change to prevent deadlocks
  useEffect(() => {
    if (!user) {
      setSyncing(false);
      return;
    }

    let isMounted = true;
    console.log('User signed in, starting cloud sync...');
    setSyncing(true);

    const performSync = async () => {
      try {
        const { saved: cloudWords, apiKey: cloudKey, srsData: cloudSrs, orKey: cloudOr } = await cloudLoad(user.id);

        if (!isMounted) return;

        if (cloudWords.length > 0) {
          setSaved(cloudWords);
          lsSet(KEYS.SAVED, cloudWords);
        } else {
          const local = lsGet(KEYS.SAVED, []);
          if (local.length > 0) await cloudSave(user.id, local, lsGet(KEYS.API, ''));
        }

        if (cloudKey) {
          setApiKey(cloudKey);
          lsSet(KEYS.API, cloudKey);
        } else {
          const localKey = lsGet(KEYS.API, '');
          if (localKey) await cloudSave(user.id, cloudWords, localKey);
        }

        if (cloudSrs && Object.keys(cloudSrs).length > 0) {
          setSrsData(cloudSrs);
          lsSet(KEYS.SRS, cloudSrs);
        }

        if (cloudOr) {
          setOrKeyState(cloudOr);
          lsSet(KEYS.OR_KEY, cloudOr);
        } else {
          const localOr = lsGet(KEYS.OR_KEY, '');
          if (localOr) await cloudSave(user.id, cloudWords, undefined, undefined, localOr);
        }
      } catch (e) {
        console.warn('Cloud load failed', e);
      } finally {
        if (isMounted) {
          setSyncing(false);
        }
      }
    };

    performSync();

    return () => {
      isMounted = false;
    };
  }, [user]);

  // Re-pull the saved list when the tab comes back to the foreground or
  // reconnects. The sync above only fires on auth changes, so a phone that
  // keeps the tab alive for days never sees words added on another device.
  useEffect(() => {
    if (!user) return;
    const resync = () => {
      if (document.visibilityState !== 'visible') return;
      cloudLoad(user.id).then(({ saved: cloudWords }) => {
        if (cloudWords.length > 0) {
          setSaved(cloudWords);
          lsSet(KEYS.SAVED, cloudWords);
        }
      }).catch(() => {});
    };
    document.addEventListener('visibilitychange', resync);
    window.addEventListener('online', resync);
    return () => {
      document.removeEventListener('visibilitychange', resync);
      window.removeEventListener('online', resync);
    };
  }, [user]);

  useEffect(() => { setOrKey(orKey); }, [orKey]);

  const handleSaveOrKey = (key) => {
    lsSet(KEYS.OR_KEY, key);
    setOrKeyState(key);
    if (user) cloudSave(user.id, lsGet(KEYS.SAVED, []), undefined, undefined, key).catch(() => {});
  };

  const needsKey = authReady && !apiKey && activeTab === 'dictionary';

  const handleSaveKey = (key) => {
    lsSet(KEYS.API, key);
    setApiKey(key);
    setShowKeyModal(false);
    if (user) cloudSave(user.id, lsGet(KEYS.SAVED, []), key).catch(() => {});
  };

  const handleSaveToggle = (result, updateOnly = false) => {
    setSaved(current => {
      const exists = current.some(s => s.word?.toLowerCase() === result.word?.toLowerCase());
      let next;
      if (updateOnly) {
        next = exists
          ? current.map(s => s.word?.toLowerCase() === result.word?.toLowerCase() ? result : s)
          : current;
      } else {
        next = exists
          ? current.filter(s => s.word?.toLowerCase() !== result.word?.toLowerCase())
          : [result, ...current];
      }
      lsSet(KEYS.SAVED, next);
      if (user) cloudSave(user.id, next).catch(e => console.warn('☁️ Cloud save failed:', e));
      return next;
    });
  };

  const handleRemoveWord = (word) => {
    setSaved(prev => {
      const next = prev.filter(s => s.word?.toLowerCase() !== word.toLowerCase());
      lsSet(KEYS.SAVED, next);
      if (user) cloudSave(user.id, next).catch(() => {});
      return next;
    });
  };

  const handleSrsUpdate = (newSrs) => {
    setSrsData(newSrs);
    lsSet(KEYS.SRS, newSrs);
    if (user) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        cloudSave(user.id, lsGet(KEYS.SAVED, []), undefined, newSrs).catch(() => {});
      }, 2000);
    }
  };

  const handleGoogleLogin = () => {
    signInWithGoogle().catch(e => alert('Login failed: ' + e.message));
  };
  const handleLogout = () => signOutUser();

  const learnDue = getLearnDueCount(saved, srsData);

  const tabs = [
    { id: 'dictionary', icon: '📚', label: 'Dict' },
    { id: 'learn',      icon: '🎴', label: 'Learn',    badge: learnDue },
    { id: 'quiz',       icon: '🧠', label: 'Quiz' },
    { id: 'practice',   icon: '✏️',  label: 'Practice' },
    { id: 'daily',      icon: '📖', label: 'Daily' },
    { id: 'listen',     icon: '🔊', label: 'Listen' },
    { id: 'profile',    icon: '👤', label: 'Profile' },
  ];

  return (
    <>
      {(needsKey || showKeyModal) && <ApiKeyModal onSave={handleSaveKey} onGoogleLogin={handleGoogleLogin} onCancel={() => setShowKeyModal(false)} isEdit={showKeyModal} user={user} />}

      <div className="app-header">
        <div className="app-brand">
          <span className="app-title">Mingalar</span>
          <span className="app-subtitle">EN · MY Dictionary</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {syncing && <span style={{ fontSize: 11, color: 'var(--text3)' }}>⟳ syncing…</span>}
          {user && (
            <img src={user.user_metadata?.avatar_url || user.user_metadata?.picture} alt="" style={{ width: 28, height: 28, borderRadius: '50%', border: '2px solid var(--accent)' }} />
          )}
          <span style={{ fontSize: 10, color: 'var(--text3)', fontFamily: 'var(--font-en)' }}>v2.0 · {__BUILD_ID__}</span>
        </div>
      </div>

      <OfflineBanner />

      <div className="content-area">
        {activeTab === 'dictionary' && apiKey && (
          <DictionaryTab apiKey={apiKey} saved={saved} onSaveToggle={handleSaveToggle} pendingSearch={pendingSearch} onPendingClear={() => setPendingSearch(null)} />
        )}
        {activeTab === 'learn' && (
          <LearnTab saved={saved} srsData={srsData} onSrsUpdate={handleSrsUpdate} />
        )}
        {activeTab === 'quiz' && (
          <QuizTab apiKey={apiKey} saved={saved} />
        )}
        {activeTab === 'practice' && (
          <PracticeTab apiKey={apiKey} />
        )}
        {activeTab === 'daily' && (
          <DailyTab apiKey={apiKey} orKey={orKey} saved={saved} />
        )}
        {activeTab === 'listen' && (
          <ListenTab saved={saved} onSaveToggle={handleSaveToggle} orKey={orKey} user={user} onLogin={handleGoogleLogin} />
        )}
        {activeTab === 'profile' && (
          <ProfileTab
            apiKey={apiKey} saved={saved}
            orKey={orKey} onSaveOrKey={handleSaveOrKey}
            onEditKey={() => setShowKeyModal(true)}
            onRemoveWord={handleRemoveWord}
            onSaveToggle={handleSaveToggle}
            onSwitchTab={(word) => { setPendingSearch(word); setActiveTab('dictionary'); }}
            user={user} syncing={syncing}
            onLogin={handleGoogleLogin} onLogout={handleLogout}
            srsData={srsData} streak={streak}
          />
        )}
      </div>

      <nav className="bottom-nav">
        {tabs.map(tab => (
          <button
            key={tab.id}
            className={`nav-item${activeTab === tab.id ? ' active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            <span className="nav-icon-wrap">
              <span className="nav-icon">{tab.icon}</span>
              {tab.badge > 0 && <span className="nav-badge">{tab.badge > 99 ? '99+' : tab.badge}</span>}
            </span>
            <span className="nav-label">{tab.label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}
