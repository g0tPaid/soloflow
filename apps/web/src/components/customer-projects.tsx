'use client';

import { PROJECT_STAGES, completedProjectStages, type CustomerProject, type ProjectStage } from '@/lib/customer-projects';

export function ProjectProgress({ stage, completedStages }: { stage: CustomerProject['stage']; completedStages?: ProjectStage[] }) {
  const completed = new Set(completedProjectStages(stage, completedStages));
  const active = PROJECT_STAGES.findIndex(label => !completed.has(label));
  const percent = Math.round((completed.size / PROJECT_STAGES.length) * 100);
  return <div className="space-y-2">
    <div className="flex items-center justify-between text-xs text-muted-foreground">
      <span>{completed.size} of {PROJECT_STAGES.length} stages completed</span>
      <strong className="text-foreground">{percent}%</strong>
    </div>
    <div role="progressbar" aria-label="Project progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-2 overflow-hidden rounded-full bg-muted">
      <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: percent + '%' }} />
    </div>
    <ol aria-label="Project progress" className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
      {PROJECT_STAGES.map((label, index) => {
        const done = completed.has(label);
        const current = index === active;
        return <li key={label} aria-current={current ? 'step' : undefined} className={'rounded-xl border p-2 text-xs ' + (done ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : current ? 'border-red-500 bg-red-50 font-semibold text-red-700' : 'border-slate-200 text-slate-500')}>
          <div className="mb-1 h-1.5 rounded-full bg-slate-200"><div className={'h-full rounded-full ' + (done ? 'bg-emerald-600' : current ? 'bg-red-600' : '')} /></div>
          <span>{done ? '✓ ' : (index + 1) + '. '}{label}</span>
        </li>;
      })}
    </ol>
  </div>;
}
