import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { sendEmail } from '@/lib/email';
import { wrapEmailTemplate } from '@/lib/emailTemplate';

export async function POST(req: Request) {
  try {
    const host = req.headers.get('host') || 'localhost:3000';
    const protocol = host.includes('localhost') ? 'http' : 'https';
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || `${protocol}://${host}`;

    const { email } = await req.json();

    if (!email) {
      return NextResponse.json({ error: 'E-mail é obrigatório' }, { status: 400 });
    }

    console.log('[Recuperar] Iniciando recuperação para:', email);

    // 1. Buscar o perfil para obter a 'conta' (que forma o pseudo-email)
    const { data: profiles, error: profileError } = await supabaseAdmin
      .from('usuarios')
      .select('conta, nome, email, status')
      .ilike('email', email.trim());

    if (profileError || !profiles || profiles.length === 0) {
      console.warn('[Recuperar] E-mail não encontrado no banco de dados. Erro:', profileError);
      // Retornar sucesso silencioso por segurança, mas o UI do usuário pode decidir o que mostrar
      return NextResponse.json({
        success: true,
        info: 'E-mail não encontrado na base (silencioso)',
        tried: email.trim().toLowerCase()
      });
    }

    // Se houver mais de um perfil com o mesmo e-mail, priorizamos o que está "ativo"
    const activeProfile = profiles.find(p => p.status === 'ativo');
    const profile = activeProfile || profiles[0];

    console.log('[Recuperar] Perfis encontrados:', profiles.length, '| Escolhido:', profile);

    const pseudoEmail = `${profile.conta.toLowerCase().replace(/\s+/g, '')}@proconsig.system`;
    console.log('[Recuperar] Gerando link para o pseudo-email:', pseudoEmail);

    // 2. Gerar link de recuperação via Supabase Admin
    // Esse link redirecionará para a URL de site configurada no Supabase (geralmente localhost:3000 ou vercel-url)
    // com um access_token no fragmento da URL (#).
    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'recovery',
      email: pseudoEmail,
      options: {
        redirectTo: `${siteUrl}/redefinir`,
      }
    });

    if (linkError) {
      console.error('[Recuperar] Erro do Supabase Admin ao gerar link:', linkError);
      return NextResponse.json({ error: 'Erro ao gerar link de recuperação.' }, { status: 500 });
    }

    const resetLink = linkData.properties.action_link;
    console.log('[Recuperar] Link gerado com sucesso. Enviando e-mail...');

    // 3. Enviar o email via Resend para o email REAL
    const emailResult = await sendEmail({
      to: email,
      subject: 'Recuperação de Senha - CentralPagamentos',
      html: wrapEmailTemplate(`
        <p style="margin-top: 0; font-size: 16px;">Olá <strong>${profile.nome}</strong>,</p>
        <p style="font-size: 15px;">Recebemos uma solicitação para redefinir a sua senha no <strong>Central Pagamentos</strong>.</p>
        <p style="font-size: 15px;">Para criar uma nova senha, clique no botão de redefinição abaixo:</p>
        
        <div style="text-align: center; margin: 25px 0;">
          <a href="${resetLink}" style="background-color: #ea8508; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: 600; display: inline-block; font-size: 15px;">Redefinir Minha Senha</a>
        </div>

        <!-- Warning Card -->
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #192e69; border-radius: 8px; padding: 15px; margin: 25px 0; font-size: 13px; color: #64748b;">
          <p style="margin: 0 0 8px 0; font-weight: 600; color: #192e69;">Atenção:</p>
          <ul style="margin: 0; padding-left: 20px; line-height: 1.5;">
            <li>Este link é de uso único e expirará em <strong>30 minutos</strong>.</li>
            <li>Se você não solicitou a redefinição de sua senha, por favor ignore este e-mail. Nenhuma alteração foi feita na sua conta.</li>
          </ul>
        </div>

        <p style="font-size: 14px; color: #64748b; margin-bottom: 0;">Se precisar de assistência adicional, entre em contato com o suporte.</p>
      `)
    });

    if (!emailResult.success) {
      console.error('[Recuperar] Envio do e-mail falhou:', emailResult.error);
      return NextResponse.json({ error: 'Falha ao enviar e-mail. Verifique o serviço de notificações.' }, { status: 500 });
    }

    console.log('[Recuperar] E-mail de recuperação enviado com sucesso para:', email);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('Recovery Error:', err);
    return NextResponse.json({ error: 'Erro interno no servidor de recuperação.' }, { status: 500 });
  }
}
