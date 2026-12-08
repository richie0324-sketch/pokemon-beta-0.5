import React, { useMemo, useState } from 'react';
import { X, BarChart3, Settings, GraduationCap, Copy, Download, Trash2, ChevronLeft } from 'lucide-react';
import { usePracticeUiStore } from '../../store/usePracticeUiStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { showToast } from '../../store/useToastStore';
import { audioService } from '../../services/audioService';
import { dayKey, PracticeMode, PracticeProfile, PracticeSettings, PracticeStorage } from '../../services/practice/practiceStorage';
import { SKILLS } from '../../services/practice/skillRegistry';
import { ALL_STRANDS, Strand, STRAND_NAMES } from '../../services/practice/types';
import {
    buildReport,
    classToCsv,
    decodeMany,
    encodeReport,
    percent,
    StudentReport,
    summariseClass,
    summariseStudent,
    TeacherStore,
} from '../../services/practice/report';

type Tab = 'progress' | 'settings' | 'teacher';

const formatDate = (ts: number): string => (ts ? new Date(ts).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) : '-');

const LevelDots: React.FC<{ level: number }> = ({ level }) => (
    <span className="inline-flex gap-0.5 align-middle" aria-label={`Level ${level} of 5`}>
        {[1, 2, 3, 4, 5].map(i => (
            <span key={i} className={`w-2.5 h-2.5 rounded-full ${i <= level ? 'bg-yellow-400' : 'bg-slate-600'}`} />
        ))}
    </span>
);

/** Per-skill table used for both the student's own view and the teacher's drill-down. */
const SkillTable: React.FC<{ report: StudentReport }> = ({ report }) => (
    <div className="space-y-4">
        {ALL_STRANDS.map(strand => (
            <div key={strand}>
                <h4 className="text-yellow-400 font-bold text-sm uppercase tracking-wide mb-1">{STRAND_NAMES[strand]}</h4>
                <div className="space-y-1">
                    {SKILLS.filter(s => s.strand === strand).map(skill => {
                        const s = report.skills[skill.id];
                        return (
                            <div key={skill.id} className="bg-slate-900 rounded px-3 py-2 text-sm">
                                <div className="flex justify-between items-center gap-2">
                                    <span className="text-white font-bold">{skill.name}</span>
                                    {s ? <LevelDots level={s.level} /> : <span className="text-slate-500 text-xs">Not started</span>}
                                </div>
                                {s && (
                                    <div className="text-slate-400 text-xs mt-1">
                                        Level {s.level}: {skill.levels[s.level - 1]} · {percent(s.correct, s.attempts)}% of {s.attempts} · {s.avgSec}s each
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>
        ))}
        {Object.keys(report.chapters).length > 0 && (
            <div>
                <h4 className="text-yellow-400 font-bold text-sm uppercase tracking-wide mb-1">Chapter questions</h4>
                {Object.entries(report.chapters).map(([topic, c]) => (
                    <div key={topic} className="bg-slate-900 rounded px-3 py-2 text-sm flex justify-between">
                        <span className="text-white font-bold capitalize">{topic}</span>
                        <span className="text-slate-400 text-xs">{percent(c.correct, c.attempts)}% of {c.attempts}</span>
                    </div>
                ))}
            </div>
        )}
    </div>
);

const WeekStrip: React.FC<{ report: StudentReport }> = ({ report }) => {
    const now = Date.now();
    const days = [6, 5, 4, 3, 2, 1, 0].map(i => {
        const ts = now - i * 86400000;
        return { label: new Date(ts).toLocaleDateString('en-AU', { weekday: 'short' }), count: report.daily[dayKey(ts)]?.[0] ?? 0 };
    });
    return (
        <div className="grid grid-cols-7 gap-1 text-center">
            {days.map((d, i) => (
                <div key={i} className={`rounded py-1 ${d.count > 0 ? 'bg-green-700 text-white' : 'bg-slate-900 text-slate-500'}`}>
                    <div className="text-[10px] uppercase">{d.label}</div>
                    <div className="text-sm font-bold">{d.count}</div>
                </div>
            ))}
        </div>
    );
};

// ---------- Student progress ----------

const ProgressTab: React.FC = () => {
    const trainerId = usePlayerStore(state => state.trainerId);
    const profiles = useMemo(() => PracticeStorage.listProfiles(), []);
    const [selectedKey, setSelectedKey] = useState<string>(() =>
        profiles.some(p => p.key === trainerId) ? trainerId : profiles[0]?.key ?? ''
    );
    const profile: PracticeProfile | undefined = profiles.find(p => p.key === selectedKey)?.profile;

    if (!profile) {
        return <p className="text-slate-300 text-sm">No practice recorded on this device yet. Answer some questions in a battle and your progress will appear here.</p>;
    }

    const report = buildReport(profile);
    const overview = summariseStudent(report);
    const code = encodeReport(report);

    const copyCode = async () => {
        try {
            await navigator.clipboard.writeText(code);
            audioService.playSfx('correct');
            showToast('Report code copied. Send it to your teacher.', 'success');
        } catch {
            showToast('Could not copy automatically. Select the code below and copy it.', 'warning');
        }
    };

    return (
        <div className="space-y-4">
            {profiles.length > 1 && (
                <select
                    value={selectedKey}
                    onChange={e => setSelectedKey(e.target.value)}
                    className="w-full bg-slate-900 text-white border border-slate-600 rounded px-3 py-2 text-sm"
                >
                    {profiles.map(p => (
                        <option key={p.key} value={p.key}>{p.profile.name || 'Unnamed'}</option>
                    ))}
                </select>
            )}

            <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-slate-900 rounded p-2"><div className="text-xl font-bold text-white">{overview.attempts}</div><div className="text-[10px] text-slate-400 uppercase">Questions</div></div>
                <div className="bg-slate-900 rounded p-2"><div className="text-xl font-bold text-white">{overview.accuracy}%</div><div className="text-[10px] text-slate-400 uppercase">Correct</div></div>
                <div className="bg-slate-900 rounded p-2"><div className="text-xl font-bold text-white">{overview.last7}</div><div className="text-[10px] text-slate-400 uppercase">Last 7 days</div></div>
            </div>

            <WeekStrip report={report} />
            <SkillTable report={report} />

            <div className="bg-slate-900 rounded p-3 space-y-2">
                <h4 className="text-white font-bold text-sm">Send your report to your teacher</h4>
                <button onClick={copyCode} className="w-full py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded flex items-center justify-center gap-2 text-sm">
                    <Copy size={16} /> COPY REPORT CODE
                </button>
                <textarea readOnly value={code} onFocus={e => e.target.select()} className="w-full h-16 bg-black/50 border border-slate-700 rounded p-2 text-[10px] text-slate-300 font-mono resize-none" />
            </div>
        </div>
    );
};

// ---------- Settings ----------

const SettingsTab: React.FC = () => {
    const [settings, setSettings] = useState<PracticeSettings>(() => PracticeStorage.getSettings());

    const update = (next: PracticeSettings) => {
        PracticeStorage.setSettings(next);
        setSettings(PracticeStorage.getSettings());
        audioService.playSfx('click');
    };

    const toggleStrand = (strand: Strand) => {
        const has = settings.strands.includes(strand);
        if (has && settings.strands.length === 1) {
            showToast('Keep at least one area switched on.', 'warning');
            return;
        }
        update({ ...settings, strands: has ? settings.strands.filter(s => s !== strand) : [...settings.strands, strand] });
    };

    const modes: { id: PracticeMode; title: string; detail: string }[] = [
        { id: 'basics', title: 'Basic skills (adaptive)', detail: 'Times tables, decimals and fractions. Questions get harder or easier in blocks of five, based on how you go.' },
        { id: 'chapter', title: 'Chapter questions', detail: 'The original questions for your region: Linear Equations or Probability.' },
    ];

    return (
        <div className="space-y-4">
            <div className="space-y-2">
                <h4 className="text-white font-bold text-sm">Battle questions</h4>
                {modes.map(m => (
                    <button
                        key={m.id}
                        onClick={() => update({ ...settings, mode: m.id })}
                        className={`w-full text-left rounded-lg border-2 p-3 transition-colors ${settings.mode === m.id ? 'border-yellow-400 bg-slate-900' : 'border-slate-700 bg-slate-900/50 hover:border-slate-500'}`}
                    >
                        <div className="text-white font-bold text-sm">{m.title}</div>
                        <div className="text-slate-400 text-xs mt-1">{m.detail}</div>
                    </button>
                ))}
            </div>

            {settings.mode === 'basics' && (
                <div className="space-y-2">
                    <h4 className="text-white font-bold text-sm">Areas to practise</h4>
                    {ALL_STRANDS.map(strand => (
                        <label key={strand} className="flex items-center gap-3 bg-slate-900 rounded px-3 py-2 cursor-pointer">
                            <input type="checkbox" checked={settings.strands.includes(strand)} onChange={() => toggleStrand(strand)} className="w-5 h-5" />
                            <span className="text-white text-sm font-bold">{STRAND_NAMES[strand]}</span>
                            <span className="text-slate-500 text-xs ml-auto">{SKILLS.filter(s => s.strand === strand).length} skills</span>
                        </label>
                    ))}
                </div>
            )}
            <p className="text-slate-500 text-xs">Changes apply from the next question.</p>
        </div>
    );
};

// ---------- Teacher view ----------

const TeacherTab: React.FC = () => {
    const [reports, setReports] = useState<StudentReport[]>(() => TeacherStore.load());
    const [pasted, setPasted] = useState('');
    const [openId, setOpenId] = useState<string | null>(null);

    const addReports = () => {
        const { reports: found, failed } = decodeMany(pasted);
        if (found.length === 0) {
            showToast(failed > 0 ? 'Those codes could not be read. Ask the student to copy the code again.' : 'No report codes found in that text.', 'error');
            return;
        }
        setReports(TeacherStore.merge(found));
        setPasted('');
        showToast(`${found.length} report${found.length === 1 ? '' : 's'} added${failed > 0 ? `, ${failed} could not be read` : ''}.`, failed > 0 ? 'warning' : 'success');
    };

    const downloadCsv = () => {
        const blob = new Blob([classToCsv(reports)], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `class-practice-${dayKey(Date.now())}.csv`;
        link.click();
        URL.revokeObjectURL(url);
    };

    const removeStudent = (r: StudentReport) => {
        if (!confirm(`Remove ${r.name} from this class list?`)) return;
        setReports(TeacherStore.remove(r.studentId));
        setOpenId(null);
    };

    const opened = reports.find(r => r.studentId === openId);
    if (opened) {
        const o = summariseStudent(opened);
        return (
            <div className="space-y-4">
                <button onClick={() => setOpenId(null)} className="text-blue-300 text-sm flex items-center gap-1"><ChevronLeft size={16} /> Back to class</button>
                <div className="flex justify-between items-start">
                    <div>
                        <h3 className="text-white font-bold text-lg">{opened.name}</h3>
                        <p className="text-slate-400 text-xs">Report from {formatDate(opened.generatedAt)} · last active {formatDate(o.lastActive)}</p>
                    </div>
                    <button onClick={() => removeStudent(opened)} className="text-slate-500 hover:text-red-400 p-1" title="Remove student"><Trash2 size={16} /></button>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="bg-slate-900 rounded p-2"><div className="text-xl font-bold text-white">{o.attempts}</div><div className="text-[10px] text-slate-400 uppercase">Questions</div></div>
                    <div className="bg-slate-900 rounded p-2"><div className="text-xl font-bold text-white">{o.accuracy}%</div><div className="text-[10px] text-slate-400 uppercase">Correct</div></div>
                    <div className="bg-slate-900 rounded p-2"><div className="text-xl font-bold text-white">{o.last7}</div><div className="text-[10px] text-slate-400 uppercase">Last 7 days</div></div>
                </div>
                <WeekStrip report={opened} />
                {o.needsSupport.length > 0 && (
                    <div className="bg-red-900/30 border border-red-500/40 rounded p-3 text-sm text-red-100">
                        <span className="font-bold">Needs support: </span>
                        {o.needsSupport.map(id => SKILLS.find(s => s.id === id)?.name).join(', ')}
                    </div>
                )}
                <SkillTable report={opened} />
            </div>
        );
    }

    const overviews = reports.map(r => summariseStudent(r)).sort((a, b) => a.report.name.localeCompare(b.report.name));
    const classSkills = summariseClass(reports).filter(s => s.students > 0);

    return (
        <div className="space-y-4">
            <div className="bg-slate-900 rounded p-3 space-y-2">
                <h4 className="text-white font-bold text-sm">Add student reports</h4>
                <p className="text-slate-400 text-xs">Students copy a report code from their Progress tab. Paste one or many codes here; a newer code replaces that student's older one.</p>
                <textarea value={pasted} onChange={e => setPasted(e.target.value)} placeholder="Paste report codes here..." className="w-full h-20 bg-black/50 border border-slate-700 rounded p-2 text-xs text-white font-mono resize-none" />
                <button onClick={addReports} disabled={!pasted.trim()} className="w-full py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-bold rounded text-sm">ADD REPORTS</button>
            </div>

            {reports.length === 0 ? (
                <p className="text-slate-400 text-sm">No student reports yet.</p>
            ) : (
                <>
                    <div className="flex justify-between items-center">
                        <h4 className="text-white font-bold text-sm">Class ({reports.length} {reports.length === 1 ? 'student' : 'students'})</h4>
                        <button onClick={downloadCsv} className="text-xs bg-slate-700 hover:bg-slate-600 text-white font-bold rounded px-3 py-1.5 flex items-center gap-1"><Download size={14} /> CSV</button>
                    </div>

                    <div className="space-y-1">
                        {overviews.map(o => (
                            <button key={o.report.studentId} onClick={() => setOpenId(o.report.studentId)} className="w-full text-left bg-slate-900 hover:bg-slate-700 rounded px-3 py-2">
                                <div className="flex justify-between items-center">
                                    <span className="text-white font-bold text-sm">{o.report.name}</span>
                                    <span className="text-slate-400 text-xs">{o.last7} this week · {o.accuracy}% · {formatDate(o.lastActive)}</span>
                                </div>
                                <div className="flex gap-3 text-[11px] text-slate-400 mt-1">
                                    {ALL_STRANDS.map(strand => (
                                        <span key={strand}>{STRAND_NAMES[strand]}: <span className="text-yellow-300 font-bold">{o.strandLevel[strand] ?? '-'}</span></span>
                                    ))}
                                    {o.needsSupport.length > 0 && <span className="text-red-300 ml-auto">{o.needsSupport.length} to support</span>}
                                </div>
                            </button>
                        ))}
                    </div>

                    <h4 className="text-white font-bold text-sm pt-2">Skills across the class</h4>
                    <div className="space-y-1">
                        {classSkills.map(s => (
                            <div key={s.skillId} className="bg-slate-900 rounded px-3 py-2 text-sm">
                                <div className="flex justify-between items-center gap-2">
                                    <span className="text-white font-bold">{SKILLS.find(k => k.id === s.skillId)?.name}</span>
                                    <span className="text-slate-400 text-xs shrink-0">avg level {s.avgLevel} · {s.accuracy}% · {s.students} {s.students === 1 ? 'student' : 'students'}</span>
                                </div>
                                {s.needsSupport.length > 0 && <div className="text-red-300 text-xs mt-1">Needs support: {s.needsSupport.join(', ')}</div>}
                            </div>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
};

// ---------- Shell ----------

export const PracticeHub: React.FC = () => {
    const isOpen = usePracticeUiStore(state => state.isOpen);
    const close = usePracticeUiStore(state => state.close);
    const [tab, setTab] = useState<Tab>('progress');

    if (!isOpen) return null;

    const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
        { id: 'progress', label: 'PROGRESS', icon: <BarChart3 size={16} /> },
        { id: 'settings', label: 'QUESTIONS', icon: <Settings size={16} /> },
        { id: 'teacher', label: 'TEACHER', icon: <GraduationCap size={16} /> },
    ];

    return (
        <div className="fixed inset-0 z-[200] bg-black/90 flex items-center justify-center p-2 md:p-4">
            <div className="bg-slate-800 w-full max-w-2xl rounded-xl border-4 border-slate-600 shadow-2xl overflow-hidden flex flex-col max-h-[95vh]">
                <div className="bg-slate-700 p-3 flex justify-between items-center border-b border-slate-600">
                    <h2 className="text-white font-pixel font-bold text-sm md:text-base">MATHS PRACTICE</h2>
                    <button onClick={() => { audioService.playSfx('click'); close(); }} className="text-slate-400 hover:text-white" aria-label="Close"><X size={24} /></button>
                </div>
                <div className="flex bg-slate-900 border-b border-slate-700">
                    {tabs.map(t => (
                        <button
                            key={t.id}
                            onClick={() => { audioService.playSfx('click'); setTab(t.id); }}
                            className={`flex-1 py-3 font-bold text-xs md:text-sm flex items-center justify-center gap-1.5 ${tab === t.id ? 'bg-slate-800 text-yellow-400 border-b-2 border-yellow-400' : 'text-slate-500 hover:text-slate-300'}`}
                        >
                            {t.icon} {t.label}
                        </button>
                    ))}
                </div>
                <div className="p-4 overflow-y-auto flex-1">
                    {tab === 'progress' && <ProgressTab />}
                    {tab === 'settings' && <SettingsTab />}
                    {tab === 'teacher' && <TeacherTab />}
                </div>
            </div>
        </div>
    );
};
