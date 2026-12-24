# Retenção de pedidos no CRM

O agendamento privado `tf-expire-unconverted-requests` corre diariamente às 03:15 UTC. Por execução, analisa e elimina até 500 pedidos elegíveis, começando pelos mais antigos. Não usa o navegador, Vercel, n8n ou chamadas a modelos.

## Quem é abrangido

- Pedidos novos, em preparação, com orçamento enviado, a aguardar resposta ou perdidos, incluindo os arquivados.
- A contagem começa no mais recente de criação, atualização, arquivo e atividade ligada ao pedido. São seis meses de calendário à hora de Lisboa. Um contacto feito fora do CRM deve ficar registado para contar.
- Um seguimento para hoje ou uma data futura protege o pedido. Os pedidos ganhos ou ligados a uma viagem, proposta ou email no CRM ficam fora da limpeza. Rever separadamente os casos protegidos, as obrigações de arquivo e as cópias em email e Telegram.
- Uma ficha existente é preservada. Quando só existe o pedido, a rotina guarda no diretório nome, email ou telefone e idioma, sem notas, orçamento, destino ou idades. Um email já conhecido não substitui a ficha anterior. Sem email, o mesmo nome e número identificam duplicados.
- Não se cria uma ficha a partir de dados anonimizados. A eliminação de uma ficha bloqueia a recriação a partir de pedidos pendentes que coincidam pelo email ou telefone. Ao receber um pedido de apagamento, verificar também pedidos sem ligação, eventuais duplicados e cópias externas. A rotina não decide pedidos de exercício de direitos.
- Rever a necessidade dos contactos conservados. A existência de uma ficha não autoriza comunicações comerciais.

## Operação

Aplicar primeiro a migração de retenção. Com o proprietário da base, correr a consulta de simulação antes de aplicar a migração de agendamento. Não devolve nomes nem detalhes. A simulação usa os mesmos filtros e bloqueios breves da execução real. A eliminação é definitiva após o commit. Os erros anulam a transação e os registos ocupados ficam para outra execução.

```sql
select tf_retention.cleanup_requests();
select jobname, schedule, active from cron.job
 where jobname = 'tf-expire-unconverted-requests';
select start_time, end_time, status from cron.job_run_details
 where jobid in (select jobid from cron.job where jobname = 'tf-expire-unconverted-requests')
 order by start_time desc limit 10;
```

Para suspender sem tocar nos dados, executar com o proprietário do agendamento. Para reativar, trocar `false` por `true`.

```sql
select cron.alter_job(jobid, active := false)
 from cron.job where jobname = 'tf-expire-unconverted-requests';
```

O teste `node scripts/check-request-retention.cjs` usa apenas uma base descartável com dados fictícios. Não correr a função com aplicação ativa para fazer testes em produção.
