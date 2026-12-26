import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { api } from './api'
import { get, go, guard, open, set, useS } from './store'
import { Prep, Start } from './ui/Start'
import { Work } from './ui/Work'
import { Admin, Models } from './ui/More'

function App() {
  const { route, stage, toast } = useS(), r = route.replace(/^#/, '') || '/', m = /^\/p\/([\w-]+)/.exec(r)
  useEffect(() => { guard(api.info()).then((i) => i && set({ info: i })) }, [])
  useEffect(() => { if (m) { if (get().pid !== m[1]) open(m[1]) } else { if (get().pid) set({ pid: null, P: null, M: null, stage: 'load' }); const s = /^\/s\/(.+)/.exec(r); if (s) guard(api.join(s[1])).then((x) => go(x ? '#/p/' + x.id : '#/')) } }, [r])
  return <>{m ? stage === 'work' ? <Work key={m[1]} /> : <Prep /> : r.startsWith('/admin') ? <Admin /> : r.startsWith('/models') ? <Models /> : r.startsWith('/s/') ? <div className="splash">공유 현장을 여는 중</div> : <Start />}{toast && <div key={toast.n} className={'toast' + (toast.bad ? ' bad' : '')} role="status">{toast.t}</div>}</>
}
createRoot(document.getElementById('root')!).render(<App />)
