// Basic Markdown (paragraphs, headings, lists, bold, italic, code) parsed to plain data.
// It never produces HTML: the view renders this tree as React text, so pasted markup cannot inject anything.
export type Inline={text:string;bold?:boolean;italic?:boolean;code?:boolean}
export type Block={type:'p';lines:Inline[][]}|{type:'h';inline:Inline[]}|{type:'ul'|'ol';items:Inline[][]}

export function inline(text:string):Inline[]{
 const out:Inline[]=[]
 for(const part of text.split(/(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\s](?:[^*]*[^*\s])?\*|\b_[^_\s](?:[^_]*[^_\s])?_\b)/)){
  if(!part)continue
  if(/^(\*\*|__)/.test(part)&&part.length>4)out.push({text:part.slice(2,-2),bold:true})
  else if(part.startsWith('`')&&part.length>2)out.push({text:part.slice(1,-1),code:true})
  else if(/^[*_].+[*_]$/.test(part)&&part.length>2)out.push({text:part.slice(1,-1),italic:true})
  else out.push({text:part})
 }
 return out
}

export function parseMarkdown(text:string):Block[]{
 const blocks:Block[]=[]
 for(const raw of text.replace(/\r\n?/g,'\n').split('\n')){
  const line=raw.trimEnd(),last=blocks.at(-1)
  const ul=line.match(/^\s*[-*+]\s+(.*)$/),ol=line.match(/^\s*\d+[.)]\s+(.*)$/),h=line.match(/^\s*#{1,6}\s+(.*)$/)
  if(!line.trim()){blocks.push({type:'p',lines:[]});continue}
  if(ul||ol){const type=ul?'ul':'ol',item=inline((ul??ol)![1]);if(last?.type===type)last.items.push(item);else blocks.push({type,items:[item]});continue}
  if(h){blocks.push({type:'h',inline:inline(h[1].replace(/\s*#+$/,''))});continue}
  if(last?.type==='p')last.lines.push(inline(line));else blocks.push({type:'p',lines:[inline(line)]})
 }
 return blocks.filter(b=>b.type!=='p'||b.lines.length)
}
