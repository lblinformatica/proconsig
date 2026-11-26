'use server';

import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { sendEmail } from '@/lib/email';
import { wrapEmailTemplate } from '@/lib/emailTemplate';
import nodemailer from 'nodemailer';

function createTransporter() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    console.warn('[Email] SMTP não configurado — emails não serão enviados.');
    return null;
  }
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT ?? '587'),
    secure: (process.env.SMTP_PORT ?? '587') === '465',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
}

async function sendMail(options: { to: string | string[]; subject: string; html: string }) {
  if (process.env.RESEND_API_KEY) {
    await sendEmail({ to: options.to, subject: options.subject, html: options.html });
    return;
  }
  const transporter = createTransporter();
  if (!transporter) return;
  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM ?? 'Central Pagamentos <noreply@centralpagamentos.com.br>',
      to: Array.isArray(options.to) ? options.to.join(',') : options.to,
      subject: options.subject,
      html: options.html
    });
  } catch (err) {
    console.error('[Email] Erro ao enviar:', err);
  }
}

// ── Actions ────────────────────────────────────────────────────────────────

export async function createSolicitacao(data: {
  venda_id: string;
  tipo: 'alteracao' | 'exclusao';
  motivo: string;
  solicitante_id: string;
  solicitante_nome: string;
}) {
  try {
    const { error: insertError } = await supabaseAdmin.from('solicitacoes_alteracao').insert({
      venda_id: data.venda_id,
      tipo: data.tipo,
      motivo: data.motivo,
      status: 'pendente',
      solicitante_id: data.solicitante_id,
      dados_alteracao: data.tipo === 'alteracao' ? { note: 'Aguardando edição após aprovação.' } : null
    });

    if (insertError) return { error: 'Falha ao registrar solicitação: ' + insertError.message };

    const { data: admins } = await supabaseAdmin
      .from('usuarios')
      .select('email')
      .eq('nivel', 'admin')
      .eq('status', 'ativo');

    const adminEmails = (admins ?? []).map((a: any) => a.email).filter(Boolean);

    if (adminEmails.length > 0) {
      await sendMail({
        to: adminEmails,
        subject: `Solicitação de ${data.tipo === 'exclusao' ? 'Exclusão' : 'Alteração'} de Venda — Central Pagamentos`,
        html: wrapEmailTemplate(`
          <h2 style="color: #192e69; margin-top: 0; margin-bottom: 16px; font-size: 18px;">Nova Solicitação de Venda</h2>
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #ea8508; border-radius: 8px; padding: 16px; margin: 16px 0;">
            <table style="width:100%; border-collapse: collapse; font-size: 14px;">
              <tr><td style="padding: 6px 0; color: #64748b;">Operador:</td><td style="padding: 6px 0; font-weight: 600; text-align: right; color: #0f172a;">${data.solicitante_nome}</td></tr>
              <tr><td style="padding: 6px 0; color: #64748b;">ID da Venda:</td><td style="padding: 6px 0; font-family: monospace; font-weight: 600; text-align: right; color: #0f172a;">${data.venda_id}</td></tr>
              <tr><td style="padding: 6px 0; color: #64748b;">Tipo:</td><td style="padding: 6px 0; font-weight: 600; text-align: right; color: #ea8508;">${data.tipo.toUpperCase()}</td></tr>
              <tr><td style="padding: 6px 0; color: #64748b;">Motivo:</td><td style="padding: 6px 0; font-weight: 600; text-align: right; color: #0f172a;">${data.motivo}</td></tr>
            </table>
          </div>
          <p style="margin-top: 20px; margin-bottom: 0; font-size: 14px; color: #64748b;">Acesse o painel administrativo para processar esta solicitação.</p>
        `)
      });
    }

    return { success: true };
  } catch (err: any) {
    return { error: 'Erro interno: ' + err.message };
  }
}

export async function adminResolveSolicitacao(
  solicitacaoId: string,
  decision: 'aprovada' | 'rejeitada',
  adminId: string
) {
  try {
    const { data: sol, error: solError } = await supabaseAdmin
      .from('solicitacoes_alteracao')
      .select('*, vendas(cpf, valor)')
      .eq('id', solicitacaoId)
      .single();

    if (solError || !sol) return { error: 'Solicitação não encontrada: ' + (solError?.message ?? 'sem dados') };

    const { data: solicitante } = await supabaseAdmin
      .from('usuarios')
      .select('id, nome, email')
      .eq('id', sol.solicitante_id)
      .single();

    // Atualizar solicitação
    const { error: updErr } = await supabaseAdmin
      .from('solicitacoes_alteracao')
      .update({ status: decision, aprovador_id: adminId, resolved_at: new Date().toISOString() })
      .eq('id', solicitacaoId);

    if (updErr) return { error: 'Falha ao atualizar solicitação: ' + updErr.message };

    // Processar exclusão aprovada
    if (decision === 'aprovada' && sol.tipo === 'exclusao') {
      const { error: delErr } = await supabaseAdmin.from('vendas').delete().eq('id', sol.venda_id);
      if (delErr) console.error('Falha ao excluir venda:', delErr);
    }

    // Notificação interna
    const titulo = decision === 'aprovada' ? 'Venda Aprovada para Ação' : 'Solicitação Rejeitada';
    const mensagem = decision === 'aprovada'
      ? `Sua solicitação de ${sol.tipo} da venda (CPF ${sol.vendas?.cpf}) foi aprovada.`
      : `Sua solicitação de ${sol.tipo} da venda (CPF ${sol.vendas?.cpf}) foi rejeitada pelo administrador.`;

    await supabaseAdmin.from('notificacoes').insert({
      usuario_id: sol.solicitante_id,
      tipo: decision,
      titulo,
      mensagem,
      lida: false,
      link: '/vendas'
    });

    // Email para o solicitante
    if (solicitante?.email) {
      await sendMail({
        to: solicitante.email,
        subject: `Sua solicitação de ${sol.tipo} foi ${decision} — Central Pagamentos`,
        html: wrapEmailTemplate(`
          <h2 style="color: ${decision === 'aprovada' ? '#16a34a' : '#dc2626'}; margin-top: 0; margin-bottom: 16px; font-size: 18px;">
            Notificação de Decisão Administrativa
          </h2>
          <p style="font-size: 15px;">Olá <strong>${solicitante.nome}</strong>,</p>
          <p style="font-size: 15px;">${mensagem}</p>
          <p style="margin-top: 20px; margin-bottom: 0; font-size: 14px; color: #64748b;">Acesse o sistema para verificar os detalhes.</p>
        `)
      });
    }

    return { success: true };
  } catch (err: any) {
    return { error: 'Erro interno: ' + err.message };
  }
}
