begin;
-- Existing immutable envelopes stay unchanged. Only new server-rendered messages gain HTML.
do $$declare definition text;begin
 definition:=pg_get_functiondef('public.hub_notice_envelope(uuid,uuid,jsonb,text)'::regprocedure);
 if position('''from'',''to'',''subject'',''text''' in definition)=0 then raise exception 'Confira contrato do envelope antes da expansão';end if;
 definition:=replace(definition,'''from'',''to'',''subject'',''text''','''from'',''to'',''subject'',''text'',''html''');
 execute definition;
end$$;
notify pgrst,'reload schema';
commit;
