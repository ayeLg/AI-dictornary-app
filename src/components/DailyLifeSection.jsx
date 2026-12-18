import { useState, useRef, useEffect } from 'react';
import { DAILY_SCENARIOS, fetchDailyLifePrompts, checkDailyLifeEnglish } from '../lib/groq';
import { lsGet, lsSet } from '../lib/storage';

const today = () => new Date().toISOString().slice(0, 10);
const STORAGE_KEY = () => `ming_dailylife_${today()}`;

const TIME_META = {
  Morning:   { icon: '🌅', color: 'var(--gold)' },
  Afternoon: { icon: '☀️', color: '#38bdf8' },
  Evening:   { icon: '🌆', color: 'var(--accent2)' },
  Night:     { icon: '🌙', color: '#c084fc' },
};

function speakEnglish(text) {
  if (typeof window === 'undefined' || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
  u.rate = 0.92;
  window.speechSynthesis.speak(u);
}

function MomentCard({
  moment,
  index,
  revealed,
  practiced,
  onToggleReveal,
  onTogglePracticed,
  apiKey,
  hasKey,
}) {
  const [checkOpen, setCheckOpen] = useState(false);
  const [attempt, setAttempt] = useState('');
  const [listening, setListening] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState(null);
  const [checkError, setCheckError] = useState(null);
  const recogRef = useRef(null);

  const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const meta = TIME_META[moment.time_slot] || { icon: '🕒', color: 'var(--text3)' };

  useEffect(() => {
    return () => {
      recogRef.current?.stop();
    };
  }, []);

  const runCheck = async (textToCheck) => {
    const clean = (textToCheck ?? attempt).trim();
    if (!clean || !hasKey || checking) return;
    setChecking(true);
    setCheckError(null);
    try {
      const res = await checkDailyLifeEnglish(moment.burmese, moment.english, clean, apiKey);
      setCheckResult(res);
      if (res?.is_correct && !practiced) onTogglePracticed(index);
    } catch (e) {
      setCheckError(e.message);
    } finally {
      setChecking(false);
    }
  };

  const toggleMic = (e) => {
    e.stopPropagation();
    if (listening) {
      recogRef.current?.stop();
      setListening(false);
      return;
    }
    if (!SR) return;
    const recognition = new SR();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.continuous = false;
    recogRef.current = recognition;
    recognition.onresult = (ev) => {
      const spoken = ev.results[0][0].transcript;
      setAttempt(spoken);
      setListening(false);
      runCheck(spoken);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
    setListening(true);
    setCheckResult(null);
    setCheckError(null);
    window.speechSynthesis?.cancel();
  };

  const badgeStyle = (nat) => {
    if (nat === 'natural') return { bg: 'rgba(16,185,129,0.12)', border: 'rgba(16,185,129,0.3)', color: 'var(--green)', text: '✓ Natural!' };
    if (nat === 'understandable') return { bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.3)', color: 'var(--gold)', text: '👌 Close / Understandable' };
    return { bg: 'rgba(239,68,68,0.12)', border: 'rgba(239,68,68,0.3)', color: 'var(--red)', text: '✏️ Let’s tweak it' };
  };

  return (
    <div
      className={`dl-card${revealed ? ' revealed' : ''}${practiced ? ' practiced' : ''}`}
      onClick={() => onToggleReveal(index)}
    >
      {/* Top Meta Row */}
      <div className="dl-card-top">
        <div className="dl-time-wrap">
          <span style={{ fontSize: 13 }}>{meta.icon}</span>
          <span className="dl-time-label" style={{ color: meta.color }}>{moment.time_slot}</span>
          {moment.tag_my && <span className="dl-tag-my">· {moment.tag_my}</span>}
        </div>
        <button
          type="button"
          className={`dl-done-btn${practiced ? ' done' : ''}`}
          onClick={(e) => { e.stopPropagation(); onTogglePracticed(index); }}
          title={practiced ? 'Practiced' : 'Mark practiced'}
        >
          {practiced ? '✓ Done' : '○ Done'}
        </button>
      </div>

      {/* Main Content: Myanmar Practice vs English Reveal */}
      {!revealed ? (
        <div className="dl-body">
          <div className="dl-my-main">{moment.burmese}</div>
          <div className="dl-hint-row">
            <span className="dl-tap-hint">🗣️ English လို ပြောကြည့်ပြီး နှိပ်စစ်ပါ → 🇬🇧</span>
          </div>
        </div>
      ) : (
        <div className="dl-body">
          <div className="dl-en-row">
            <div className="dl-en-main">{moment.english}</div>
            <button
              type="button"
              className="dl-speak-btn"
              onClick={(e) => { e.stopPropagation(); speakEnglish(moment.english); }}
              title="Listen"
            >
              🔊
            </button>
          </div>

          {moment.alt_english && (
            <div className="dl-alt-en">
              <span className="dl-alt-label">or:</span> &ldquo;{moment.alt_english}&rdquo;
            </div>
          )}

          <div className="dl-my-sub">{moment.burmese}</div>

          {moment.key_phrase && (
            <div className="dl-phrase-pill">
              <span className="dl-phrase-en">💡 {moment.key_phrase}</span>
              {moment.phrase_my && <span className="dl-phrase-my"> — {moment.phrase_my}</span>}
            </div>
          )}
        </div>
      )}

      {/* Card Footer Actions */}
      <div className="dl-card-actions" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="dl-action-btn"
          onClick={() => onToggleReveal(index)}
        >
          {revealed ? '🇲🇲 MY ပြန်ကြည့်' : '🇬🇧 EN ကြည့်မယ်'}
        </button>
        <button
          type="button"
          className={`dl-action-btn${checkOpen ? ' active' : ''}`}
          onClick={() => setCheckOpen(v => !v)}
        >
          {checkOpen ? '✕ Close' : '🎙️ ငါပြောတာစစ်မယ်'}
        </button>
      </div>

      {/* Optional Try & Check Drawer */}
      {checkOpen && (
        <div className="dl-check-box" onClick={(e) => e.stopPropagation()}>
          <div className="dl-check-input-row">
            <input
              type="text"
              className="modal-input dl-check-input"
              placeholder="Type or speak your English..."
              value={attempt}
              onChange={(e) => setAttempt(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runCheck()}
            />
            {SR && (
              <button
                type="button"
                className={`dl-mic-mini${listening ? ' listening' : ''}`}
                onClick={toggleMic}
                disabled={checking}
                title="Speak English"
              >
                {listening ? '⏹' : '🎤'}
              </button>
            )}
            <button
              type="button"
              className="dl-check-submit"
              onClick={() => runCheck()}
              disabled={!attempt.trim() || checking || !hasKey}
            >
              {checking ? '...' : 'Check'}
            </button>
          </div>

          {listening && (
            <div style={{ fontSize: 11, color: '#f87171', marginTop: 6, fontFamily: 'var(--font-my)' }}>
              နားထောင်နေသည်... English လို ပြောပါ
            </div>
          )}

          {checkError && (
            <div style={{ fontSize: 12, color: '#f87171', marginTop: 6 }}>⚠️ {checkError}</div>
          )}

          {checkResult && (
            <div className="dl-check-result">
              {(() => {
                const st = badgeStyle(checkResult.naturalness);
                return (
                  <span
                    className="dl-check-badge"
                    style={{ background: st.bg, borderColor: st.border, color: st.color }}
                  >
                    {st.text}
                  </span>
                );
              })()}
              <div className="dl-check-fb">{checkResult.feedback_my}</div>
              {checkResult.better_en && (
                <div className="dl-check-better">
                  <span>✨ {checkResult.better_en}</span>
                  <button
                    type="button"
                    className="dl-speak-mini"
                    onClick={() => speakEnglish(checkResult.better_en)}
                  >
                    🔊
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function DailyLifeSection({ apiKey, hasKey }) {
  const cached = lsGet(STORAGE_KEY(), null);
  const [scenario, setScenario] = useState(cached?.scenario || 'random');
  const [customTopic, setCustomTopic] = useState(cached?.customTopic || '');
  const [data, setData] = useState(cached?.data || null);
  const [revealedMap, setRevealedMap] = useState(cached?.revealedMap || {});
  const [practicedMap, setPracticedMap] = useState(cached?.practicedMap || {});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showSetup, setShowSetup] = useState(!cached?.data);

  const persist = (next) => {
    lsSet(STORAGE_KEY(), {
      scenario: next.scenario ?? scenario,
      customTopic: next.customTopic ?? customTopic,
      data: next.data !== undefined ? next.data : data,
      revealedMap: next.revealedMap ?? revealedMap,
      practicedMap: next.practicedMap ?? practicedMap,
    });
  };

  const generate = async () => {
    const activeTheme = customTopic.trim() || scenario;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchDailyLifePrompts(activeTheme, apiKey);
      const nextRev = {};
      const nextPrac = {};
      setData(res);
      setRevealedMap(nextRev);
      setPracticedMap(nextPrac);
      setShowSetup(false);
      persist({ data: res, revealedMap: nextRev, practicedMap: nextPrac });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleReveal = (idx) => {
    setRevealedMap(prev => {
      const next = { ...prev, [idx]: !prev[idx] };
      persist({ revealedMap: next });
      return next;
    });
  };

  const togglePracticed = (idx) => {
    setPracticedMap(prev => {
      const next = { ...prev, [idx]: !prev[idx] };
      persist({ practicedMap: next });
      return next;
    });
  };

  const moments = data?.moments || [];
  const allRevealed = moments.length > 0 && moments.every((_, i) => !!revealedMap[i]);
  const practicedCount = moments.filter((_, i) => !!practicedMap[i]).length;

  const setAllLanguage = (toEnglish) => {
    const next = {};
    if (toEnglish) moments.forEach((_, i) => { next[i] = true; });
    setRevealedMap(next);
    persist({ revealedMap: next });
  };

  return (
    <div style={{ padding: '16px 20px' }}>
      {/* Intro / Setup Card */}
      {(!data || showSetup) && (
        <div className="dl-setup-panel">
          <div style={{ fontFamily: 'var(--font-my)', fontSize: 13, color: 'var(--text2)', lineHeight: 1.75, marginBottom: 14 }}>
            နေ့စဉ် ဖြစ်ပျက်တွေးတောနေကျ အကြောင်းအရာလေးတွေကို <strong style={{ color: 'var(--gold)' }}>မြန်မာလို (informal)</strong> ထုတ်ပေးမယ် → ကိုယ်တိုင် English လို ပြောကြည့်ပြီး English ပြန်ပြောင်း စစ်ကြည့်ပါ။
          </div>

          <div className="section-label">Scenario ရွေးပါ</div>
          <div className="dl-scenario-grid">
            {DAILY_SCENARIOS.map(sc => {
              const isSelected = !customTopic.trim() && scenario === sc.key;
              return (
                <button
                  key={sc.key}
                  type="button"
                  className={`dl-scenario-chip${isSelected ? ' active' : ''}`}
                  onClick={() => { setScenario(sc.key); setCustomTopic(''); }}
                >
                  <span style={{ fontSize: 16 }}>{sc.icon}</span>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700 }}>{sc.label}</div>
                    <div style={{ fontFamily: 'var(--font-my)', fontSize: 10, color: 'var(--text3)' }}>{sc.labelMy}</div>
                  </div>
                </button>
              );
            })}
          </div>

          <input
            className="modal-input"
            style={{ marginBottom: 12, fontSize: 13, fontFamily: 'var(--font-en)' }}
            placeholder="✏️ Custom day... (e.g. rainy day, at a cafe, sick day)"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
          />

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn-primary"
              onClick={generate}
              disabled={loading || !hasKey}
              style={{ flex: 1 }}
            >
              {loading ? 'Generating your day...' : '💭 Generate Daily Moments'}
            </button>
            {data && (
              <button
                type="button"
                className="def-edit-cancel"
                onClick={() => setShowSetup(false)}
                style={{ padding: '0 14px' }}
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {error && <div className="error-banner" style={{ margin: '12px 0' }}>⚠️ {error}</div>}

      {/* Loading Skeleton */}
      {loading && (
        <div style={{ marginTop: 14 }}>
          {[1, 2, 3, 4].map(n => (
            <div key={n} className="skeleton-card" style={{ margin: '0 0 10px' }}>
              <div className="skeleton" style={{ height: 11, width: '35%', marginBottom: 10 }} />
              <div className="skeleton" style={{ height: 16, width: '92%', marginBottom: 6 }} />
              <div className="skeleton" style={{ height: 16, width: '74%' }} />
            </div>
          ))}
        </div>
      )}

      {/* Generated Moments List */}
      {!loading && data && moments.length > 0 && (
        <div>
          {/* Top Control Bar */}
          <div className="dl-toolbar">
            <div style={{ minWidth: 0 }}>
              <div className="dl-title-my">{data.title_my || 'တနေ့တာ အတွေးများ'}</div>
              <div className="dl-progress-txt">
                {practicedCount}/{moments.length} practiced · {Object.values(revealedMap).filter(Boolean).length}/{moments.length} EN shown
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                className="dl-mini-btn"
                onClick={() => setShowSetup(v => !v)}
                title="Change scenario"
              >
                🎭 Scene
              </button>
              <button
                type="button"
                className="dl-mini-btn accent"
                onClick={generate}
                disabled={loading || !hasKey}
                title="Generate new moments"
              >
                ↻ New
              </button>
            </div>
          </div>

          {/* Global MY <-> EN Switch */}
          <div className="dir-toggle-row" style={{ marginBottom: 14 }}>
            <button
              type="button"
              className={`dir-toggle-btn${!allRevealed ? ' active' : ''}`}
              onClick={() => setAllLanguage(false)}
            >
              🇲🇲 All Myanmar (Practice)
            </button>
            <button
              type="button"
              className={`dir-toggle-btn${allRevealed ? ' active' : ''}`}
              onClick={() => setAllLanguage(true)}
            >
              🇬🇧 All English (Check)
            </button>
          </div>

          {/* Cards */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {moments.map((m, idx) => (
              <MomentCard
                key={`${data.title_my || 'day'}-${idx}`}
                moment={m}
                index={idx}
                revealed={!!revealedMap[idx]}
                practiced={!!practicedMap[idx]}
                onToggleReveal={toggleReveal}
                onTogglePracticed={togglePracticed}
                apiKey={apiKey}
                hasKey={hasKey}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
