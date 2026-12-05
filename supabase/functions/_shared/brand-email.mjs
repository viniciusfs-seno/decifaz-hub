export const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))

// Inline styles and tables intentionally support email clients without web fonts or scripts.
export function brandEmail({title,intro,actionLabel,actionUrl,details=[],footer='Decifaz Hub · Portal interno da equipe'}){
 const e=escapeHtml
 return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>${e(title)}</title></head><body style="margin:0;padding:0;background:#f5f6fa;color:#1f2433;font-family:Arial,Helvetica,sans-serif"><div style="display:none;max-height:0;overflow:hidden">${e(intro)}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f6fa"><tr><td align="center" style="padding:28px 16px"><table role="presentation" width="560" cellspacing="0" cellpadding="0" style="width:100%;max-width:560px;background:#ffffff;border:1px solid #d9d9d9;border-radius:12px;overflow:hidden"><tr><td style="padding:24px 28px;background:#3a4a6f;color:#ffffff;font-size:24px;font-weight:700;letter-spacing:-0.5px">decifaz<span style="color:#ff6a13">.</span><span style="display:block;margin-top:5px;font-size:13px;font-weight:400;letter-spacing:0;color:#ffffff">Hub · Portal interno</span></td></tr><tr><td style="padding:28px"><h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;color:#1f2433">${e(title)}</h1><p style="margin:0 0 24px;font-size:16px;line-height:1.6;color:#1f2433">${e(intro)}</p>${actionUrl?`<table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="border-radius:8px;background:#ff6a13"><a href="${e(actionUrl)}" style="display:inline-block;padding:14px 22px;border:1px solid #ff6a13;border-radius:8px;color:#1f2433;text-decoration:none;font-size:16px;font-weight:700">${e(actionLabel)}</a></td></tr></table>`:''}${details.map(p=>`<p style="margin:20px 0 0;font-size:14px;line-height:1.6;color:#505e79">${e(p)}</p>`).join('')}<hr style="margin:28px 0 18px;border:0;border-top:1px solid #d9d9d9"><p style="margin:0;font-size:13px;line-height:1.6;color:#505e79">${e(footer)}</p></td></tr></table></td></tr></table></body></html>`
}

export function authEmail(kind,{siteUrl='{{ .SiteURL }}',tokenHash='{{ .TokenHash }}'}={}){
 const content={
  invite:{title:'Seu convite para o Decifaz Hub',intro:'Você recebeu um convite para integrar a equipe. Confirme o convite e escolha sua senha para começar.',actionLabel:'Preparar meu acesso',type:'invite',details:['O acesso ao espaço só será concedido após o aceite do convite.','O link é pessoal e temporário. Se ele expirar, peça um novo envio à Administração.']},
  recovery:{title:'Defina sua senha',intro:'Use o botão abaixo para escolher uma nova senha de acesso ao Decifaz Hub.',actionLabel:'Escolher nova senha',type:'recovery',details:['Se você não solicitou esta alteração, ignore esta mensagem. Sua senha atual permanece válida.','O link é pessoal e temporário. Não o encaminhe a outras pessoas.']},
  email_change:{title:'Confirme seu novo e-mail',intro:'Confirme a alteração do e-mail usado no seu acesso ao Decifaz Hub.',actionLabel:'Confirmar e-mail',type:'email_change',details:['Se você não solicitou esta alteração, procure a Administração.']},
  password_changed:{title:'Sua senha foi alterada',intro:'A senha da sua conta no Decifaz Hub foi atualizada.',actionLabel:'Abrir o Hub',details:['Se você não fez esta alteração, use a recuperação de senha e avise a Administração.']},
  magic_link:{title:'Acesse o Hub com sua senha',intro:'O Decifaz Hub utiliza e-mail e senha. Abra o portal para entrar ou recuperar sua senha.',actionLabel:'Abrir o Hub',details:['Novos integrantes precisam de convite da Administração.']},
 }[kind]
 if(!content)throw Error('Tipo de e-mail não suportado')
 // Fragment credentials never reach frontend hosting access logs or Referrer headers.
 const actionUrl=content.type?`${siteUrl}#auth=${content.type}&token_hash=${tokenHash}&type=${content.type}`:siteUrl
 const result={subject:'Decifaz Hub · '+content.title,html:brandEmail({...content,actionUrl}),text:content.intro+'\n\n'+actionUrl+'\n\n'+content.details.join('\n')}
 return result
}
