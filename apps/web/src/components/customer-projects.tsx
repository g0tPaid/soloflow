'use client';

import { PROJECT_STAGES, projectStageIndex, type CustomerProject } from '@/lib/customer-projects';


export function ProjectProgress({ stage }: { stage: CustomerProject['stage'] }) {
  const active = projectStageIndex(stage);
  return <ol aria-label="Project progress" className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
    {PROJECT_STAGES.map((label, index) => <li key={label} aria-current={index === active ? 'step' : undefined} className={'rounded-xl border p-2 text-xs ' + (index === active ? 'border-red-500 bg-red-50 font-semibold text-red-700' : index < active ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 text-slate-500')}>
      <div className="mb-1 h-1.5 rounded-full bg-slate-200"><div className={'h-full rounded-full ' + (index === active ? 'bg-red-600' : index < active ? 'bg-emerald-600' : '')}/></div>
      <span>{index < active ? '✓ ' : (index + 1) + '. '}{label}</span>
    </li>)}
  </ol>;
}

