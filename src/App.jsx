import React, { useEffect } from 'react'
import { app, useApp, loadIndex, go } from './store.js'
import { loadConfig } from './ai.js'
import { PAGE_CSS } from './render.jsx'
import { Toast } from './ui.jsx'
import { Home, Plan, Generating } from './Home.jsx'
import { Editor } from './Editor.jsx'
import { ThumbPlan } from './Thumb.jsx'
import { ShortsPlan, ShortsEditor } from './Shorts.jsx'
import { Guide } from './Guide.jsx'

export default function App() {
  const page = useApp((s) => s.route.page)
  useEffect(() => { loadIndex(); loadConfig(); if (new URLSearchParams(location.search).has('guide')) go('guide') }, [])
  useEffect(() => { const h = (e) => { if (app.get().saved === 'saving') { e.preventDefault(); e.returnValue = '' } }; window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h) }, [])
  const P = { home: Home, plan: Plan, generating: Generating, editor: Editor, thumbPlan: ThumbPlan, shortsPlan: ShortsPlan, shorts: ShortsEditor, guide: Guide }[page] || Home
  return <><style>{PAGE_CSS}</style><P key={page} /><Toast /></>
}
