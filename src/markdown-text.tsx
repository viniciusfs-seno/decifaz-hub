import {Fragment} from 'react'
import {parseMarkdown,type Inline} from './markdown'
const Text=({parts}:{parts:Inline[]})=><>{parts.map((p,i)=>p.code?<code key={i}>{p.text}</code>:p.bold?<strong key={i}>{p.text}</strong>:p.italic?<em key={i}>{p.text}</em>:<Fragment key={i}>{p.text}</Fragment>)}</>
// Renders saved text with basic Markdown as React elements only (no HTML), so it is safe for any input.
export function MarkdownText({text}:{text:string}){
 return <div className="markdown-text">{parseMarkdown(text).map((b,i)=>b.type==='h'?<p key={i}><strong><Text parts={b.inline}/></strong></p>:b.type==='p'?<p key={i}>{b.lines.map((l,j)=><Fragment key={j}>{j>0&&<br/>}<Text parts={l}/></Fragment>)}</p>:b.type==='ul'?<ul key={i}>{b.items.map((l,j)=><li key={j}><Text parts={l}/></li>)}</ul>:<ol key={i}>{b.items.map((l,j)=><li key={j}><Text parts={l}/></li>)}</ol>)}</div>
}
