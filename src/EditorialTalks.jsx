import React, { useState } from 'react';
import { editorialTalks } from './editorial-talks.js';

const PAGE_SIZE = 20;
const months = [...new Set(editorialTalks.map((item) => item.month))];
const monthLabel = (key) => key.slice(0, 4) + '년 ' + Number(key.slice(5)) + '월';

export default function EditorialTalks({ onWrite }) {
  const [month, setMonth] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const entries = month ? editorialTalks.filter((item) => item.month === month) : editorialTalks;
  return (
    <section className="editorial-talks" aria-label="운영팀 토크">
      <header className="editorial-head">
        <div><h2>운영팀 토크</h2><p>이음챗 운영팀이 준비한 대화 주제 {editorialTalks.length}개예요. 회원이 쓴 글은 아니에요.</p></div>
        <label>주제 분류월
          <select value={month} onChange={(event) => { setMonth(event.target.value); setLimit(PAGE_SIZE); }}>
            <option value="">전체 기간</option>
            {months.map((item) => <option key={item} value={item}>{monthLabel(item)}</option>)}
          </select>
        </label>
      </header>
      {entries.slice(0, limit).map((item) => (
        <article className="row talk editorial-card" key={item.id}>
          <div className="grow">
            <div className="line1"><b>{item.topic}</b><span className="tag">운영팀</span><span className="meta">{item.category}</span></div>
            <p className="text editorial-question">{item.question}</p>
          </div>
        </article>
      ))}
      <footer className="editorial-actions">
        {limit < entries.length && <button className="btn sm ghost" onClick={() => setLimit((value) => value + PAGE_SIZE)}>주제 더 보기 ({Math.min(limit, entries.length)}/{entries.length})</button>}
        <button className="btn sm ghost" onClick={onWrite}>내 토크 쓰기</button>
      </footer>
    </section>
  );
}
