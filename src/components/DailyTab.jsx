import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { CONTEXTS, fetchDaily, fetchDailyWordList } from '../lib/groq';
import { lsGet, lsSet } from '../lib/storage';
import DailyLifeSection from './DailyLifeSection';

/* ── Sentence helpers ──────────────────────────────────────────── */
function WordTooltip({ word, meaning, anchorRect, onClose }) {
  const ref = useRef(null);
  const [style, setStyle] = useState({ position: 'fixed', visibility: 'hidden', top: 0, left: 0, zIndex: 9999 });

  // Position after render so we know tooltip dimensions
  useEffect(() => {
    if (!ref.current || !anchorRect) return;
    const tip = ref.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const PAD = 8;

    // Prefer below; flip above if not enough space
    let top = anchorRect.bottom + 6;
    if (top + tip.height + PAD > vh) top = anchorRect.top - tip.height - 6;

    // Center horizontally on anchor, then clamp to viewport
    let left = anchorRect.left + anchorRect.width / 2 - tip.width / 2;
    left = Math.max(PAD, Math.min(left, vw - tip.width - PAD));

    setStyle({ position: 'fixed', top, left, zIndex: 9999, visibility: 'visible' });
  }, [anchorRect]);

  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('touchstart', close); };
  }, [onClose]);

  return createPortal(
    <div ref={ref} className="word-tooltip-box" style={style}>
      <span className="word-tooltip-word">{word}</span>
      {meaning
        ? <span className="word-tooltip-my">{meaning}</span>
        : <span className="word-tooltip-none">meaning မရှိသေးပါ</span>}
    </div>,
    document.body
  );
}

function SentenceItem({ sentence, wordsUsed, saved }) {
  const [copied, setCopied] = useState(false);
  const [tooltip, setTooltip] = useState(null); // { word, rect, meaning }

  const copy = () => {
    navigator.clipboard?.writeText(sentence).then(() => {
      setCopied(true); setTimeout(() => setCopied(false), 2000);
    });
  };

  const getMeaning = (word) => {
    const w = saved?.find(s => s.word.toLowerCase() === word.toLowerCase());
    if (!w) return null;
    return w.meanings?.[0]?.definitions?.[0]?.definition_my || w.myanmar_meaning || null;
  };

  const handleWordClick = (e, word) => {
    e.stopPropagation();
    if (tooltip?.word === word) { setTooltip(null); return; }
    setTooltip({ word, rect: e.currentTarget.getBoundingClientRect(), meaning: getMeaning(word) });
  };

  const renderText = () => {
    if (!wordsUsed?.length) return sentence;
    const regex = new RegExp(`(${wordsUsed.map(w => w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')})`, 'gi');
    return sentence.split(regex).map((p, i) => {
      if (!wordsUsed.some(w => w.toLowerCase() === p.toLowerCase())) return p;
      return (
        <mark
          key={i}
          className={`daily-word-mark${tooltip?.word === p.toLowerCase() ? ' active' : ''}`}
          onClick={(e) => handleWordClick(e, p.toLowerCase())}
        >{p}</mark>
      );
    });
  };

  return (
    <div className="sentence-item" onClick={() => setTooltip(null)}>
      <div className="sentence-text">{renderText()}</div>
      <button className={`copy-btn${copied ? ' copied' : ''}`} onClick={copy}>{copied ? '✓' : '⎘'}</button>
      {tooltip && (
        <WordTooltip
          word={tooltip.word}
          meaning={tooltip.meaning}
          anchorRect={tooltip.rect}
          onClose={() => setTooltip(null)}
        />
      )}
    </div>
  );
}

function DailyLoadingState() {
  return (
    <div className="tab-fade">
      <div style={{textAlign:'center', padding:'36px 20px 16px'}}>
        <div style={{fontSize:48, marginBottom:12}}>✨</div>
        <div style={{color:'var(--text2)', fontSize:14}}>Daily sentences တည်ဆောက်နေသည်...</div>
      </div>
      {CONTEXTS.map(c => (
        <div key={c.key} className="skeleton-card" style={{marginBottom:10}}>
          <div className="skeleton" style={{height:12, width:'30%', marginBottom:12}} />
          {[95,82,88].map((w,i) => <div key={i} className="skeleton" style={{height:14, width:`${w}%`, marginBottom:8}} />)}
        </div>
      ))}
    </div>
  );
}

/* ── Word List (Daily Common Words) ───────────────────────────── */
const LEVELS = [
  { key: 'basic',        icon: '🟢', label: 'Basic',        labelMy: 'အခြေခံ',     color: 'var(--green)' },
  { key: 'intermediate', icon: '🟡', label: 'Intermediate', labelMy: 'အလယ်အလတ်', color: 'var(--gold)'  },
  { key: 'advanced',     icon: '🔴', label: 'Advanced',     labelMy: 'အဆင့်မြင့်', color: 'var(--red)'  },
];

const today = () => new Date().toISOString().slice(0, 10);
const cacheKey = (level) => `ming_wlist_${level}_${today()}`;

function WordListSection({ apiKey }) {
  const [level, setLevel] = useState('basic');
  const [words, setWords] = useState(() => lsGet(cacheKey('basic'), null));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [flipped, setFlipped] = useState({}); // {idx: bool} show/hide example

  const switchLevel = (lv) => {
    setLevel(lv);
    setWords(lsGet(cacheKey(lv), null));
    setError(null);
    setFlipped({});
  };

  const generate = async () => {
    setLoading(true); setError(null);
    try {
      const data = await fetchDailyWordList(level, apiKey);
      setWords(data);
      lsSet(cacheKey(level), data);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  const toggleFlip = (i) => setFlipped(p => ({ ...p, [i]: !p[i] }));

  const activeLevel = LEVELS.find(l => l.key === level);

  return (
    <div style={{padding:'16px 20px'}}>
      {/* Level selector */}
      <div style={{display:'flex', gap:8, marginBottom:16}}>
        {LEVELS.map(lv => (
          <button key={lv.key} onClick={() => switchLevel(lv.key)}
            style={{flex:1, padding:'9px 6px', borderRadius:10, border:'1px solid var(--border)',
              background: level === lv.key ? 'var(--card)' : 'transparent',
              borderColor: level === lv.key ? lv.color : 'var(--border)',
              color: level === lv.key ? lv.color : 'var(--text3)', cursor:'pointer'}}>
            <div style={{fontSize:16}}>{lv.icon}</div>
            <div style={{fontSize:11, fontWeight:700, marginTop:2}}>{lv.label}</div>
            <div style={{fontFamily:'var(--font-my)', fontSize:10, color:'var(--text3)'}}>{lv.labelMy}</div>
          </button>
        ))}
      </div>

      <button className="btn-primary" onClick={generate} disabled={loading || !apiKey} style={{marginBottom:16}}>
        {loading ? 'Generating...' : `${activeLevel.icon} Generate ${activeLevel.label} Words`}
      </button>

      {error && <div className="error-banner" style={{marginBottom:12}}>⚠️ {error}</div>}

      {!words && !loading && (
        <div className="empty-state" style={{marginTop:0, paddingTop:20}}>
          <div className="empty-state-icon">📖</div>
          <div style={{fontFamily:'var(--font-my)', fontSize:13}}>
            {activeLevel.label} level words {10} လုံး ထုတ်ပေးမည်
          </div>
        </div>
      )}

      {words && (
        <div style={{display:'flex', flexDirection:'column', gap:10}}>
          <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:4}}>
            <div style={{fontSize:10, fontWeight:700, color:'var(--text3)', textTransform:'uppercase', letterSpacing:1}}>
              {activeLevel.icon} {activeLevel.label} · {words.length} words · {today()}
            </div>
            <button onClick={generate} disabled={loading}
              style={{fontSize:11, color:'var(--accent2)', background:'none', border:'none', cursor:'pointer', fontFamily:'var(--font-en)'}}>
              ↻ Refresh
            </button>
          </div>

          {words.map((w, i) => (
            <div key={i} className="wlist-card" onClick={() => toggleFlip(i)}>
              <div style={{display:'flex', justifyContent:'space-between', alignItems:'flex-start'}}>
                <div>
                  <div style={{display:'flex', alignItems:'baseline', gap:8}}>
                    <div style={{fontFamily:'var(--font-title)', fontSize:20, color:'var(--text)', fontWeight:700}}>{w.word}</div>
                    {w.pos && <div style={{fontSize:11, color:activeLevel.color, fontWeight:700, textTransform:'uppercase'}}>{w.pos}</div>}
                  </div>
                  <div style={{fontFamily:'var(--font-my)', fontSize:14, color:'var(--gold)', marginTop:3}}>{w.myanmar_meaning}</div>
                </div>
                <div style={{fontSize:12, color:'var(--text3)', marginTop:4}}>{flipped[i] ? '▲' : '▼'}</div>
              </div>

              {flipped[i] && w.example_en && (
                <div style={{marginTop:10, paddingTop:10, borderTop:'1px solid var(--border)'}}>
                  <div style={{fontSize:13, color:'var(--text2)', fontFamily:'var(--font-en)', fontStyle:'italic', lineHeight:1.5}}>
                    "{w.example_en}"
                  </div>
                  {w.example_my && (
                    <div style={{fontFamily:'var(--font-my)', fontSize:12, color:'var(--text3)', marginTop:4, lineHeight:1.6}}>
                      {w.example_my}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Main DailyTab ─────────────────────────────────────────────── */
export default function DailyTab({ apiKey, orKey, saved }) {
  const [subTab, setSubTab] = useState('sentences');
  const [dailyState, setDailyState] = useState('idle');
  const [selected, setSelected]     = useState(() => saved.map(w => w.word));
  const [result, setResult]         = useState(null);
  const [error, setError]           = useState(null);
  const MIN = 3;
  const hasKey = !!(apiKey || orKey);

  const toggle    = (w) => setSelected(p => p.includes(w) ? p.filter(x => x !== w) : [...p, w]);
  const selectAll = () => setSelected(saved.map(w => w.word));
  const clearAll  = () => setSelected([]);

  const generate = async () => {
    const words = saved.filter(w => selected.includes(w.word));
    if (words.length < MIN) return;
    setDailyState('loading'); setError(null);
    try {
      const data = await fetchDaily(words, apiKey);
      setResult(data); setDailyState('done');
    } catch (e) { setError(e.message); setDailyState('idle'); }
  };

  if (subTab === 'sentences' && dailyState === 'loading') return <DailyLoadingState />;

  return (
    <div className="tab-fade">
      <div className="sub-tab-bar">
        <button className={`sub-tab-btn${subTab === 'sentences' ? ' active' : ''}`} onClick={() => setSubTab('sentences')}>✨ Sentences</button>
        <button className={`sub-tab-btn${subTab === 'life' ? ' active' : ''}`} onClick={() => setSubTab('life')}>💭 Daily Life</button>
        <button className={`sub-tab-btn${subTab === 'words' ? ' active' : ''}`} onClick={() => setSubTab('words')}>📚 Word List</button>
      </div>

      {subTab === 'life' && <DailyLifeSection apiKey={apiKey} hasKey={hasKey} />}

      {subTab === 'words' && <WordListSection apiKey={apiKey} />}

      {subTab === 'sentences' && dailyState === 'done' && result && (
        <div>
          <div style={{padding:'14px 20px 10px', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
            <div style={{fontSize:14, fontWeight:600, color:'var(--text)'}}>Daily Sentences</div>
            <button onClick={() => setDailyState('idle')} style={{fontSize:12, color:'var(--accent2)', background:'none', border:'none', cursor:'pointer', fontFamily:'var(--font-en)'}}>
              ← Regenerate
            </button>
          </div>
          {CONTEXTS.map(ctx => {
            const items = result[ctx.key] || [];
            if (!items.length) return null;
            return (
              <div key={ctx.key} className="context-card">
                <div className="context-header">
                  <span className="context-icon">{ctx.icon}</span>
                  <span className="context-title">{ctx.label}</span>
                </div>
                {items.map((s, i) => <SentenceItem key={i} sentence={s.sentence} wordsUsed={s.words_used} saved={saved} />)}
              </div>
            );
          })}
        </div>
      )}

      {subTab === 'sentences' && !(dailyState === 'done' && result) && (
        <div className="section-wrap">
          <div className="section-title">Daily Usage</div>
          <p style={{fontSize:13, color:'var(--text2)', lineHeight:1.7, marginBottom:16}}>
            Saved words တွေကို တနေ့တာ real-life English sentences ထဲ သုံးပြမည်။
          </p>

          {saved.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">📖</div>
              <div>Words မရှိသေးပါ။<br />Dictionary မှ words Save လုပ်ပါ။</div>
            </div>
          ) : (
            <>
              <div className="toggle-controls">
                <div className="section-label" style={{margin:0}}>Words ရွေးပါ ({selected.length}/{saved.length})</div>
                <div style={{display:'flex', gap:10}}>
                  <button className="text-btn" onClick={selectAll}>All</button>
                  <button className="text-btn" onClick={clearAll}>None</button>
                </div>
              </div>
              <div className="word-toggles">
                {saved.map(w => (
                  <button key={w.word} className={`word-toggle${selected.includes(w.word) ? ' on' : ''}`} onClick={() => toggle(w.word)}>
                    {w.word}
                  </button>
                ))}
              </div>
              {error && <div className="error-banner"><span>{error}</span></div>}
              <button className="btn-primary" onClick={generate} disabled={selected.length < MIN} style={{marginTop:4}}>
                {selected.length >= MIN ? '✨ Daily Sentences ထုတ်မည်' : `Words ${MIN} ခုအနည်းဆုံးရွေးပါ`}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
