'use client';

import { useState } from 'react';
import { PROJECT_STAGES, projectStageIndex, canReviewProduct, type CustomerProject, type ProjectProduct, type ProductDecision } from '@/lib/customer-projects';

type Review = (projectId: string, product: ProjectProduct, decision: ProductDecision, comment: string) => Promise<void>;

export function ProjectProgress({ stage }: { stage: CustomerProject['stage'] }) {
  const active = projectStageIndex(stage);
  return <ol aria-label="Project progress" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
    {PROJECT_STAGES.map((label, index) => <li key={label} aria-current={index === active ? 'step' : undefined} className={'rounded-xl border p-2 text-xs ' + (index === active ? 'border-red-500 bg-red-50 font-semibold text-red-700' : index < active ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 text-slate-500')}>
      <div className="mb-1 h-1.5 rounded-full bg-slate-200"><div className={'h-full rounded-full ' + (index === active ? 'bg-red-600' : index < active ? 'bg-emerald-600' : '')}/></div>
      <span>{index < active ? '✓ ' : (index + 1) + '. '}{label}</span>
    </li>)}
  </ol>;
}

function ProductReview({ project, product, onReview }: { project: CustomerProject; product: ProjectProduct; onReview?: Review }) {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(decision: ProductDecision) {
    if (!onReview || busy) return;
    if (decision === 'REVISION_REQUESTED' && !comment.trim()) { setError('Please describe the requested change.'); return; }
    setBusy(true); setError('');
    try { await onReview(project.id, product, decision, comment.trim()); setComment(''); }
    catch { setError('Could not save your decision. Please refresh and try again.'); }
    finally { setBusy(false); }
  }
  return <article className="space-y-3 rounded-xl border border-slate-200 p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <h4 className="font-semibold">{product.name}</h4><span className="text-xs text-slate-600">{product.decision.replaceAll('_',' ')}</span>
    </div>
    <p className="whitespace-pre-wrap text-sm">{product.specifications}</p>
    <p className="text-sm">{product.quantity} pieces · {product.sellingPrice === null ? 'Pricing pending' : project.currency + ' ' + product.sellingPrice + ' / piece'}</p>
    {product.customerComment && <p className="text-sm text-slate-600">Your comment: {product.customerComment}</p>}
    {onReview && canReviewProduct(project,product) && <div className="space-y-2">
      <textarea aria-label="Product review comment" value={comment} onChange={e=>setComment(e.target.value)} maxLength={2000} className="w-full rounded-lg border p-2 text-sm" placeholder="Comments or requested changes" />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={()=>void submit('APPROVED')} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm text-white">Approve</button>
        <button type="button" disabled={busy} onClick={()=>void submit('REVISION_REQUESTED')} className="rounded-lg border px-3 py-2 text-sm">Request changes</button>
        <button type="button" disabled={busy} onClick={()=>void submit('REJECTED')} className="rounded-lg border px-3 py-2 text-sm">Reject</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>}
  </article>;
}

export function CustomerProjects({ projects, onReview }: { projects: CustomerProject[]; onReview?: Review }) {
  if (!projects.length) return null;
  return <section aria-label="My projects" className="space-y-4 text-slate-900">
    <h2 className="text-xl font-semibold">My Projects</h2>
    {projects.map(project => <article key={project.id} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div><h3 className="text-lg font-semibold">{project.name}</h3><p className="text-sm text-slate-600">{project.description}</p></div>
      <ProjectProgress stage={project.stage}/>
      <p className="text-sm font-medium">{project.products.filter(p=>p.decision==='APPROVED').length} of {project.products.length} products approved</p>
      <div className="grid gap-3 md:grid-cols-2">{project.products.map(product=><ProductReview key={product.id} project={project} product={product} onReview={onReview}/>)}</div>
    </article>)}
  </section>;
}
