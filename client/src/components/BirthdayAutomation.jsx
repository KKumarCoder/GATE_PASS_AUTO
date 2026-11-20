import {useEffect,useState,useRef} from 'react';
import {
  Send,Gift,PartyPopper,Cake,Clock,CheckCircle2,AlertCircle,ImagePlus,Eye,RefreshCw,
  Save,Search,Sparkles,MessageCircle,CalendarDays,Layers,Palette,Check,X,RotateCcw,
  SlidersHorizontal,GraduationCap
} from 'lucide-react';
import {useData,useDebounce} from '../hooks/useData';
import {api,post,message} from '../services/api';
import {DataState,Field,Avatar,act,Modal} from './UI';
import './BirthdayAutomation.css';

const keys=['enabled','sendTime','background','wishesFrom','templateName','language','templateMode','selectedTemplate','classRules'];

const DEFAULT_CLASS_RULES = {
  junior: ['BALVATIKA 1', 'BALVATIKA 2', 'BALVATIKA 3', '1', '1st', '2', '3', '4', '5'],
  senior: ['6', '7', '8', '9', '10', '11', '12'],
  purple: [],
  landscape: [],
  staff: []
};

const CLASS_PRESETS = [
  { label: 'Balvatika', classes: ['BALVATIKA 1', 'BALVATIKA 2', 'BALVATIKA 3'] },
  { label: 'Class 1–5', classes: ['1', '1st', '2', '3', '4', '5'] },
  { label: 'Class 6–8', classes: ['6', '7', '8'] },
  { label: 'Class 1–8', classes: ['1', '1st', '2', '3', '4', '5', '6', '7', '8'] },
  { label: 'Class 9–12', classes: ['9', '10', '11', '12'] }
];

function CardImage({url, alt}){
  const [src,setSrc]=useState('');
  useEffect(()=>{
    let active=true,blob;
    setSrc('');
    if(url) {
      if (/^https?:\/\//i.test(url)) {
        setSrc(url);
      } else {
        api.get(url.replace(/^\/api/,''),{responseType:'blob'}).then(r=>{
          blob=URL.createObjectURL(r.data);
          if(active) setSrc(blob);
          else URL.revokeObjectURL(blob);
        }).catch(()=>{});
      }
    }
    return()=>{active=false;if(blob)URL.revokeObjectURL(blob);};
  },[url]);
  return src?<img src={src} alt={alt||"Birthday card template"}/>:<div className="birthday-art-empty"><Cake size={36}/><span>Loading template…</span></div>;
}

export default function BirthdayAutomation(){
  const query=useData('/birthdays');
  const [sendingId,setSendingId]=useState('');
  const [form,setForm]=useState(null);
  const [busy,setBusy]=useState(false);
  const [preview,setPreview]=useState('');
  const [tab,setTab]=useState('today');
  const [error,setError]=useState('');

  useEffect(()=>{
    if(query.data?.config) {
      const cfg = query.data.config;
      setForm({
        enabled: !!cfg.enabled,
        sendTime: cfg.sendTime || '07:00',
        background: cfg.background || 'https://res.cloudinary.com/wtm7u1ie/image/upload/v1795148774/srps-gatepass/uploads/48f2d285-8fdd-445b-81f7-20f50b4450a2.jpg',
        wishesFrom: cfg.wishesFrom || 'Shree Ram Public School',
        templateName: cfg.templateName || '',
        language: cfg.language || 'en',
        templateMode: cfg.templateMode || 'class_mapped',
        selectedTemplate: cfg.selectedTemplate || 'senior',
        classRules: cfg.classRules && Object.keys(cfg.classRules).length ? cfg.classRules : DEFAULT_CLASS_RULES
      });
    }
  },[query.data]);

  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview);},[preview]);

  const set=(k,v)=>setForm(f=>({...f,[k]:v}));
  const data=query.data;
  const students=data?.students||[];
  const sent=students.filter(s=>s.delivery?.status==='SENT').length;
  const attention=students.filter(s=>['FAILED','UNKNOWN','PROCESSING'].includes(s.delivery?.status)).length;
  const templates=data?.templates||{};
  const allClasses=data?.allClasses||[];

  const dirty=!!(form&&data&&keys.some(k=>JSON.stringify(form[k]??'')!==JSON.stringify(data.config[k]??'')));

  async function showPreview(id, template = null){
    setBusy(true);
    setError('');
    try {
      const url = `/birthdays/preview/${id}${template ? `?template=${template}` : ''}`;
      const r = await api.get(url, {responseType:'blob'});
      setPreview(URL.createObjectURL(r.data));
    } catch {
      setError('Could not load the card. Save your design preferences first and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function showTemplatePreview(tplId) {
    if (tplId === 'staff') {
      const staffCelebrating = students.find(s => s.isStaff);
      if (staffCelebrating) return showPreview(staffCelebrating._id, tplId);
      setBusy(true);
      try {
        const r = await api.get('/staff-directory');
        const first = r.data?.items?.find(m => m.photo) || r.data?.items?.[0];
        if (first?._id) return showPreview(first._id, tplId);
      } catch {
        // fallback
      } finally {
        setBusy(false);
      }
    }
    const sample = students.find(s=>s.photo && !s.isStaff) || students.find(s=>!s.isStaff) || students[0];
    if (sample) {
      return showPreview(sample._id, tplId);
    }
    setBusy(true);
    try {
      const r = await api.get('/students?limit=1');
      const first = r.data?.items?.[0];
      if (first) {
        return showPreview(first._id, tplId);
      }
    } catch {
      setError('Could not find a student to preview.');
    } finally {
      setBusy(false);
    }
  }

  function assignClass(targetTplId, className) {
    if (!className) return;
    setForm(prev => {
      const rules = { ...(prev.classRules || {}) };
      for (const k of Object.keys(rules)) {
        rules[k] = (rules[k] || []).filter(c => c !== className);
      }
      rules[targetTplId] = [...(rules[targetTplId] || []), className];
      return { ...prev, classRules: rules };
    });
  }

  function removeClass(targetTplId, className) {
    setForm(prev => {
      const rules = { ...(prev.classRules || {}) };
      rules[targetTplId] = (rules[targetTplId] || []).filter(c => c !== className);
      return { ...prev, classRules: rules };
    });
  }

  function applyPreset(targetTplId, presetClasses) {
    setForm(prev => {
      const rules = { ...(prev.classRules || {}) };
      for (const k of Object.keys(rules)) {
        rules[k] = (rules[k] || []).filter(c => !presetClasses.includes(c));
      }
      rules[targetTplId] = Array.from(new Set([...(rules[targetTplId] || []), ...presetClasses]));
      return { ...prev, classRules: rules };
    });
  }

  function clearTemplateClasses(targetTplId) {
    setForm(prev => {
      const rules = { ...(prev.classRules || {}) };
      rules[targetTplId] = [];
      return { ...prev, classRules: rules };
    });
  }

  function resetDefaultRules() {
    setForm(prev => ({
      ...prev,
      classRules: DEFAULT_CLASS_RULES
    }));
  }

  return (
    <div className="birthday-workspace">
      <DataState query={query}>
        {data&&form&&<>
          <section className="birthday-hero">
            <div className="birthday-hero-confetti" aria-hidden="true">
              {Array.from({length:15},(_,i)=><i key={i} style={{left:`${5+i*6}%`,top:`${8+(i*23)%80}%`,'--confetti-angle':`${i*37}deg`,'--confetti-delay':`${i*.06}s`}}/>)}
            </div>
            <div className="birthday-hero-copy">
              <span className="birthday-eyebrow"><Sparkles size={15}/> A LITTLE JOY, EVERY DAY</span>
              <h2>{students.length?<>Today, <em>{students.length} {students.length===1?'reason':'reasons'}</em> to celebrate!</>:<>A little wish.<br/><em>A whole lot of joy.</em></>}</h2>
              <p>{students.length?'Make their special day brighter with a personal birthday wish from school.':'Your school’s next celebration starts with a thoughtful, personalised wish.'}</p>
              <div className="birthday-hero-tags">
                <span><Clock size={14}/>{data.config.sendTime} IST daily</span>
                <span><MessageCircle size={14}/>{data.provider==='apitxt'?'APITxT':'WhatsApp'}</span>
                <span className={data.config.enabled&&data.providerReady?'is-live':''}>{data.config.enabled&&data.providerReady?'Automation on':'Automation paused'}</span>
                <span><Layers size={14}/>{form.templateMode==='class_mapped'?'Class-mapped Themes':'Single Theme'}</span>
              </div>
            </div>
            <div className="birthday-hero-scene" aria-hidden="true">
              <span className="hero-orbit orbit-one"/><span className="hero-orbit orbit-two"/>
              <span className="hero-balloon hero-balloon-one"/><span className="hero-balloon hero-balloon-two"/>
              <div className="birthday-hero-icon"><Cake size={70}/><Sparkles size={25}/></div>
              <span className="hero-gift"><Gift size={34}/></span>
              <span className="hero-scene-label">HAPPY BIRTHDAY</span>
            </div>
          </section>

          <div className="birthday-metrics">
            {[[Cake,students.length,"Today's birthdays",'blue'],[CheckCircle2,sent,'Wishes submitted','green'],[AlertCircle,attention,'Need attention','amber'],[CalendarDays,data.missingDOB,'Missing birth dates','purple']].map(([Icon,count,label,color])=>(
              <div className={`birthday-metric birthday-metric-${color}`} key={label}>
                <span className={`birthday-metric-icon ${color}`}><Icon size={21}/></span>
                <div><strong>{count}</strong><span>{label}</span></div>
              </div>
            ))}
          </div>

          {!data.providerReady&&<div className="birthday-notice"><AlertCircle size={20}/><div><strong>Finish connecting WhatsApp</strong><p>Preview cards now. Automatic wishes will be available once your school’s WhatsApp connection is complete.</p></div><button type="button" onClick={()=>setTab('automation')}>View setup →</button></div>}

          <div className="birthday-tabs" role="tablist" aria-label="Birthday workspace">
            {[['today',Cake,"Today's birthdays"],['design',ImagePlus,'Card studio / Templates'],['automation',Clock,'Automation']].map(([id,Icon,label])=>(
              <button key={id} id={`birthday-tab-${id}`} role="tab" aria-selected={tab===id} aria-controls={`birthday-panel-${id}`} onClick={()=>{setTab(id);setError('');}}>
                <Icon size={17}/>{label}
              </button>
            ))}
          </div>

          {error&&<p role="alert" className="birthday-error">{error}</p>}

          <div role="tabpanel" id={`birthday-panel-${tab}`} aria-labelledby={`birthday-tab-${tab}`}>
            {tab==='today' ? (
              <section className="birthday-panel">
                <div className="birthday-section-heading">
                  <div>
                    <h2>Today’s celebrations <span className="birthday-count">{students.length}</span></h2>
                    <p>{new Date(data.day+'T12:00:00+05:30').toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Kolkata'})} · School time</p>
                  </div>
                  <button className="button secondary small" disabled={busy||dirty} onClick={query.reload}><RefreshCw size={15}/> Refresh</button>
                </div>

                {students.length ? (
                  <div className="birthday-celebration-grid">
                    {students.map((s,index)=>{
                      const birth=s.dateOfBirth?new Date(s.dateOfBirth):null;
                      const validBirth=birth&&!Number.isNaN(birth.getTime());
                      const birthLabel=validBirth?birth.toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}):'Date not recorded';
                      const age=validBirth?Number(data.day.slice(0,4))-birth.getUTCFullYear():null;
                      const status=s.delivery?.status;
                      const statusLabel=status==='SENT'?'Wish submitted':status==='FAILED'?'Needs retry':status==='UNKNOWN'?'Check delivery':status==='PROCESSING'?'Processing':(!data.config.enabled||!data.providerReady?'Automation paused':'Wish scheduled');
                      const assignedTpl = templates[s.assignedTemplate] || templates.senior;

                      return (
                        <article className={`birthday-celebration-card birthday-palette-${index%3}`} key={s._id} aria-label={`Birthday celebration for ${s.name}`}>
                          <CelebrationEffects name={s.name}/>
                          <div className="birthday-celebration-top">
                            <span><Sparkles size={14}/> BIRTHDAY TODAY</span>
                            <Cake size={25}/>
                          </div>

                          <div className="birthday-celebration-person">
                            <div className="birthday-portrait-ring">
                              <Avatar large name={s.name} photo={s.photo}/>
                              <span aria-hidden="true"><Cake size={15}/></span>
                            </div>
                            <h3>{s.name}</h3>
                            <div className="birthday-person-chips">
                              {s.isStaff ? (
                                <span className="birthday-class-chip birthday-staff-chip">Staff · {s.designation || 'Faculty'}</span>
                              ) : (
                                <span className="birthday-class-chip">Class {s.className}{s.section ? ` · ${s.section}` : ''}</span>
                              )}
                              <span className="birthday-template-chip" title="Assigned template">
                                <Palette size={12}/> {assignedTpl?.name || 'Assigned Theme'}
                              </span>
                            </div>
                            {age>0&&<p className="birthday-age">Celebrating <strong>{age}</strong> wonderful years</p>}
                          </div>

                          <div className="birthday-date-feature">
                            <CalendarDays size={22}/>
                            <div>
                              <span>DATE OF BIRTH</span>
                              <time dateTime={validBirth?birth.toISOString().slice(0,10):undefined}>{birthLabel}</time>
                            </div>
                          </div>

                          <div className="birthday-card-contact">
                            <MessageCircle size={17}/>
                            <div>
                              <span>Registered WhatsApp number</span>
                              <strong>{s.primaryMobile||'Not recorded'}</strong>
                            </div>
                          </div>

                          <div className="birthday-card-delivery">
                            <span className={`birthday-status ${(status||'pending').toLowerCase()}`}>
                              <span className="birthday-status-dot"/>{statusLabel}
                            </span>
                            {!status&&data.config.enabled&&data.providerReady&&<small>{data.config.sendTime} IST</small>}
                          </div>

                          {s.delivery?.error&&<p className="birthday-card-error">{s.delivery.error}</p>}

                          <div className="birthday-card-actions">
                            <button
                              type="button"
                              className="button primary birthday-send-wish"
                              disabled={busy||dirty||!data.providerReady||!data.config.templateName||['SENT','PROCESSING','UNKNOWN'].includes(status)}
                              title={!data.providerReady||!data.config.templateName?'Complete WhatsApp setup and save template first':dirty?'Save your changes first':'Send the birthday card to the registered WhatsApp number now'}
                              onClick={async()=>{
                                setBusy(true);
                                setSendingId(s._id);
                                setError('');
                                try {
                                  await act(()=>post(`/birthdays/send/${s._id}`),'Birthday wish submitted to WhatsApp');
                                } catch(err) {
                                  setError(message(err));
                                } finally {
                                  setBusy(false);
                                  setSendingId('');
                                  query.reload();
                                }
                              }}
                            >
                              <Send size={16}/>{sendingId===s._id?'Sending…':status==='SENT'?'Wish submitted':status==='FAILED'?'Retry birthday wish':'Send Birthday Wish'}
                            </button>
                            <button
                              type="button"
                              className="button secondary"
                              disabled={busy}
                              title="View personalised birthday card"
                              onClick={()=>showPreview(s._id, s.assignedTemplate)}
                            >
                              <Eye size={16}/> Preview birthday card
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="birthday-empty">
                    <div><Cake size={38}/></div>
                    <h3>No birthdays today</h3>
                    <p>When a student’s special day arrives, their card and delivery status will appear here.</p>
                    <button className="button secondary" onClick={()=>setTab('design')}><Eye size={16}/> Explore card studio</button>
                  </div>
                )}
                <div className="birthday-panel-foot"><CheckCircle2 size={15}/> Submitted means accepted by the WhatsApp provider. Delivery to the phone is not yet confirmed.</div>
              </section>
            ) : (
              <form onSubmit={async e=>{
                e.preventDefault();
                setBusy(true);
                setError('');
                try {
                  await act(()=>api.put('/birthdays',form),'Birthday preferences saved');
                  query.reload();
                } catch(err) {
                  setError(message(err));
                } finally {
                  setBusy(false);
                }
              }}>
                {tab==='design' ? (
                  <div className="birthday-studio-container">
                    {/* Top Mode Selector Bar */}
                    <section className="birthday-panel birthday-studio-mode">
                      <div className="birthday-section-heading">
                        <div>
                          <h2>Birthday Card Studio & Multiple Templates</h2>
                          <p>Sabhi students ko same theme na jaye — junior, senior ya custom class ranges assign karein.</p>
                        </div>
                        <button type="button" className="button secondary small" onClick={resetDefaultRules} title="Restore recommended class assignments">
                          <RotateCcw size={14}/> Reset Default Ranges
                        </button>
                      </div>

                      <div className="birthday-mode-selector">
                        <label className={`birthday-mode-card ${form.templateMode==='class_mapped'?'is-selected':''}`}>
                          <input
                            type="radio"
                            name="templateMode"
                            checked={form.templateMode==='class_mapped'}
                            onChange={()=>set('templateMode','class_mapped')}
                          />
                          <div className="birthday-mode-content">
                            <div className="birthday-mode-head">
                              <span className="birthday-mode-icon"><GraduationCap size={20}/></span>
                              <strong>Class-wise Smart Theme (Auto)</strong>
                              <span className="badge recommended">Recommended</span>
                            </div>
                            <p>Age-appropriate templates automatically delivered based on class (Junior cartoon for Balvatika/Primary, Royal Blue/Purple for Seniors). You can reassign classes anytime.</p>
                          </div>
                        </label>

                        <label className={`birthday-mode-card ${form.templateMode==='single'?'is-selected':''}`}>
                          <input
                            type="radio"
                            name="templateMode"
                            checked={form.templateMode==='single'}
                            onChange={()=>set('templateMode','single')}
                          />
                          <div className="birthday-mode-content">
                            <div className="birthday-mode-head">
                              <span className="birthday-mode-icon"><SlidersHorizontal size={20}/></span>
                              <strong>Single Theme for Everyone</strong>
                            </div>
                            <p>All classes receive one selected template across the entire school regardless of age.</p>
                          </div>
                        </label>
                      </div>
                    </section>

                    {/* Template Catalog Grid */}
                    <div className="birthday-templates-gallery">
                      {Object.entries(templates).map(([tplId, tpl])=>{
                        const assignedClasses = (form.classRules?.[tplId] || []);
                        const isSingleChosen = form.templateMode==='single' && form.selectedTemplate === tplId;

                        return (
                          <div className={`birthday-tpl-card ${isSingleChosen ? 'is-active-single' : ''}`} key={tplId}>
                            <div className="birthday-tpl-header">
                              <div>
                                <h3>{tpl.name}</h3>
                                <span className="birthday-tpl-cat">{tpl.category}</span>
                              </div>
                              <span className="birthday-tpl-format-badge">{tpl.format.toUpperCase()} · {tpl.aspectRatio}</span>
                            </div>

                            <div className="birthday-tpl-preview-box">
                              <CardImage url={tpl.file} alt={tpl.name}/>
                              <div className="birthday-tpl-overlay-actions">
                                <button
                                  type="button"
                                  className="button secondary small"
                                  onClick={()=>showTemplatePreview(tplId)}
                                  title="Preview this card with real student data"
                                >
                                  <Eye size={14}/> Live Sample Preview
                                </button>
                              </div>
                            </div>

                            {tplId === 'staff' ? (
                              <div className="birthday-tpl-staff-info">
                                <div className="birthday-single-badge" style={{background: 'rgba(15,38,72,0.12)', color: '#0f2648', borderColor: 'rgba(15,38,72,0.25)'}}>
                                  <Check size={16}/> Auto-active for Teachers & Staff
                                </div>
                                <p style={{fontSize:'12px', color:'var(--bd-muted)', margin:'4px 0 0', lineHeight:'1.4'}}>
                                  Dedicated landscape theme for all school teachers and staff with their name, photo, and official designation.
                                </p>
                              </div>
                            ) : form.templateMode === 'single' ? (
                              <div className="birthday-tpl-single-actions">
                                {isSingleChosen ? (
                                  <div className="birthday-single-badge"><Check size={16}/> Active for everyone</div>
                                ) : (
                                  <button
                                    type="button"
                                    className="button primary small"
                                    onClick={()=>{
                                      set('selectedTemplate', tplId);
                                      set('background', tpl.file);
                                    }}
                                  >
                                    Use for all classes
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className="birthday-tpl-classes-manager">
                                <div className="birthday-classes-head">
                                  <span>Assigned Classes ({assignedClasses.length})</span>
                                  {assignedClasses.length > 0 && (
                                    <button
                                      type="button"
                                      className="birthday-link-action"
                                      onClick={()=>clearTemplateClasses(tplId)}
                                    >
                                      Clear all
                                    </button>
                                  )}
                                </div>

                                {/* Preset Quick Ranges */}
                                <div className="birthday-preset-pills">
                                  <span className="preset-label">Quick Range:</span>
                                  {CLASS_PRESETS.map(preset => (
                                    <button
                                      type="button"
                                      key={preset.label}
                                      className="birthday-preset-pill"
                                      onClick={()=>applyPreset(tplId, preset.classes)}
                                      title={`Assign ${preset.classes.join(', ')} to this template`}
                                    >
                                      +{preset.label}
                                    </button>
                                  ))}
                                </div>

                                {/* Assigned Class Chips */}
                                <div className="birthday-chips-container">
                                  {assignedClasses.length > 0 ? (
                                    assignedClasses.map(c => (
                                      <span className="birthday-interactive-chip" key={c}>
                                        Class {c}
                                        <button
                                          type="button"
                                          aria-label={`Remove class ${c}`}
                                          onClick={()=>removeClass(tplId, c)}
                                        >
                                          <X size={12}/>
                                        </button>
                                      </span>
                                    ))
                                  ) : (
                                    <span className="birthday-no-classes">No classes assigned to this template.</span>
                                  )}
                                </div>

                                {/* Dropdown to add individual class */}
                                <div className="birthday-add-class-row">
                                  <select
                                    value=""
                                    onChange={e=>{
                                      if (e.target.value) {
                                        assignClass(tplId, e.target.value);
                                      }
                                    }}
                                  >
                                    <option value="">+ Assign specific class…</option>
                                    {allClasses.map(c => {
                                      const isAlreadyAssigned = assignedClasses.includes(c);
                                      let currentOwner = '';
                                      if (!isAlreadyAssigned) {
                                        for (const [otherId, clsList] of Object.entries(form.classRules || {})) {
                                          if (otherId !== tplId && (clsList || []).includes(c)) {
                                            currentOwner = ` (In ${templates[otherId]?.name || otherId})`;
                                            break;
                                          }
                                        }
                                      }
                                      return (
                                        <option key={c} value={c} disabled={isAlreadyAssigned}>
                                          {isAlreadyAssigned ? `✓ Class ${c} (Already assigned)` : `Class ${c}${currentOwner}`}
                                        </option>
                                      );
                                    })}
                                  </select>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Bottom Personalisation & Sample Tester */}
                    <section className="birthday-panel birthday-personalise-box">
                      <div className="birthday-section-heading">
                        <div>
                          <h2>Card Text & Verification</h2>
                          <p>Header school address and student details are applied to all templates automatically.</p>
                        </div>
                      </div>
                      <div className="birthday-personalise-grid">
                        <Field label="Wishes from">
                          <input required maxLength={60} value={form.wishesFrom} onChange={e=>set('wishesFrom',e.target.value)}/>
                        </Field>
                        <div className="birthday-fixed-info">
                          <span className="birthday-info-label">School Header Address</span>
                          <strong>KANHRA–BADHRA (CHARKHI-DADRI), HARYANA – 127312</strong>
                          <small>Hardened in card layout with official affiliation & contact details.</small>
                        </div>
                      </div>

                      <div className="birthday-divider"/>
                      <BirthdaySample disabled={busy||dirty} showPreview={showPreview}/>
                      {dirty&&<p className="birthday-hint">Save your changes to apply updated template rules to wishes.</p>}
                    </section>
                  </div>
                ) : (
                  <section className="birthday-panel birthday-automation">
                    <div className="birthday-section-heading">
                      <div>
                        <h2>Daily wishes, taken care of.</h2>
                        <p>Choose when your school celebrates with each family.</p>
                      </div>
                      <Clock size={25}/>
                    </div>

                    <div className="birthday-toggle-row">
                      <div>
                        <strong>Automatic birthday wishes</strong>
                        <p>Send to active students’ registered primary mobile.</p>
                      </div>
                      <label className="birthday-switch">
                        <input type="checkbox" aria-label="Enable daily birthday wishes" checked={form.enabled} onChange={e=>set('enabled',e.target.checked)}/>
                        <span/>
                      </label>
                    </div>

                    <div className="birthday-form-grid">
                      <Field label="Daily send time">
                        <input required type="time" value={form.sendTime} onChange={e=>set('sendTime',e.target.value)}/>
                        <small>India Standard Time · Asia/Kolkata</small>
                      </Field>
                      <Field label="Wishes from">
                        <input required maxLength={60} value={form.wishesFrom} onChange={e=>set('wishesFrom',e.target.value)}/>
                      </Field>
                    </div>

                    <div className="birthday-divider"/>
                    <h3><MessageCircle size={18}/> WhatsApp template</h3>
                    <div className="birthday-form-grid">
                      <Field label="Approved template name">
                        <input pattern="[a-z0-9_]*" maxLength={100} placeholder="e.g. srps_birthday_wish" value={form.templateName} onChange={e=>set('templateName',e.target.value)}/>
                      </Field>
                      <Field label="Template language">
                        <input required value={form.language} onChange={e=>set('language',e.target.value)} placeholder="en"/>
                        <small>Use the approved language code, such as en or en_US.</small>
                      </Field>
                    </div>

                    <details className="birthday-details">
                      <summary>Connection & template guide</summary>
                      <p>Use an image-header template with two body variables: student name, then wishes-from. Example: Happy Birthday, {'{{1}}'}! Best wishes from {'{{2}}'}.</p>
                      <p>For APITxT, your server needs an auth key, project reference ID and public HTTPS app URL. Generated card links expire after 24 hours.</p>
                      <p>February 29 birthdays run on February 29. Check unknown or interrupted submissions in the provider dashboard before resending.</p>
                    </details>
                  </section>
                )}

                <div className="birthday-save-bar">
                  <span>{dirty?'You have unsaved changes':'Your preferences are up to date'}</span>
                  <button className="button primary" disabled={busy||!dirty}>
                    <Save size={16}/>{busy?'Saving…':'Save changes'}
                  </button>
                </div>
              </form>
            )}
          </div>
          {dirty&&tab==='today'&&<p className="birthday-hint">You have unsaved changes in Card studio or Automation.</p>}
        </>}
      </DataState>

      {preview&&<Modal title="Birthday card preview" onClose={()=>setPreview('')}>
        <div className="birthday-preview-wrap">
          <img src={preview} alt="Personalised birthday card" style={{maxWidth:'100%',maxHeight:'80vh',borderRadius:'10px',display:'block',boxShadow:'0 10px 30px rgba(0,0,0,0.18)'}}/>
        </div>
      </Modal>}
    </div>
  );
}

function BirthdaySample({disabled,showPreview}){
  const [term,setTerm]=useState('');
  const q=useDebounce(term);
  const students=useData(q.length>=2?`/students?q=${encodeURIComponent(q)}`:null);

  return (
    <div className="birthday-sample">
      <h3><Eye size={18}/> Preview with a student</h3>
      <p>No message is sent when you preview.</p>
      <div className="birthday-search">
        <Search size={17}/>
        <input aria-label="Find student for birthday preview" placeholder="Search student name…" value={term} onChange={e=>setTerm(e.target.value)}/>
      </div>
      {q.length>=2&&(
        <div className="birthday-search-results">
          {students.loading?<p>Finding students…</p>:students.error?<p role="alert">{students.error}</p>:students.data?.items?.length?(
            students.data.items.slice(0,5).map(s=>(
              <button key={s._id} type="button" disabled={disabled} onClick={()=>showPreview(s._id)}>
                <span>
                  <strong>{s.name}</strong>
                  <small>Class {s.className} · {s.section}</small>
                </span>
                <Eye size={16}/>
              </button>
            ))
          ):<p>No matching students.</p>}
        </div>
      )}
    </div>
  );
}

function CelebrationEffects({name}) {
  const [burst,setBurst]=useState(1),[active,setActive]=useState(true);
  const timer=useRef(null);
  useEffect(()=>{timer.current=setTimeout(()=>setActive(false),3600);return()=>clearTimeout(timer.current);},[burst]);
  function celebrate(){clearTimeout(timer.current);setActive(true);setBurst(v=>v+1);}
  return (
    <>
      <div className="birthday-party-decor" aria-hidden="true">
        <span className="party-balloon balloon-pink"/><span className="party-balloon balloon-blue"/><span className="party-balloon balloon-gold"/>
        <span className="party-star star-one">✦</span><span className="party-star star-two">✧</span><span className="party-star star-three">✦</span>
      </div>
      <div className="birthday-party-launch">
        <button type="button" className="birthday-celebrate-button" onClick={celebrate} aria-label={`Play celebration effect for ${name}`}>
          <PartyPopper size={15}/> Celebrate <Gift size={15}/>
        </button>
      </div>
      {active&&<div key={burst} className="birthday-party-burst" aria-hidden="true">
        {Array.from({length:28},(_,i)=>(
          <i
            key={i}
            className={`party-confetti confetti-${i%4}`}
            style={{
              '--start':`${i%2?85:15}%`,
              '--drift':`${((i*67)%330)-165}px`,
              '--rise':`${-100-(i*29)%240}px`,
              '--fall':`${80+(i*17)%110}px`,
              '--spin':`${(i%2?1:-1)*(180+i*31)}deg`,
              '--delay':`${(i%7)*.055}s`,
              '--party-color':['#ff77bd','#54d9f2','#ffd66d','#a599ff','#6ee7b7'][i%5]
            }}
          />
        ))}
        <span className="party-gift gift-one"><Gift size={26}/></span>
        <span className="party-gift gift-two"><Gift size={20}/></span>
      </div>}
    </>
  );
}
