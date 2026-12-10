import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    const token = authHeader?.replace(/^Bearer\s+/i, '').trim();

    if (!token) {
      return NextResponse.json({ error: 'Sessão não autenticada.' }, { status: 401 });
    }

    const { data: callerData, error: callerError } = await supabaseAdmin.auth.getUser(token);
    if (callerError || !callerData?.user) {
      return NextResponse.json(
        { error: `Token inválido ou expirado.${callerError?.message ? ` (${callerError.message})` : ''}` },
        { status: 401 }
      );
    }

    const { data: callerProfile } = await supabaseAdmin
      .from('usuarios')
      .select('id, nivel, status')
      .eq('supabase_user_id', callerData.user.id)
      .single();

    if (!callerProfile || callerProfile.nivel !== 'admin' || callerProfile.status !== 'ativo') {
      return NextResponse.json({ error: 'Apenas administradores ativos podem acessar como outro usuário.' }, { status: 403 });
    }

    const body = await req.json();
    const targetUserId = body?.targetUserId;
    if (!targetUserId) {
      return NextResponse.json({ error: 'Usuário de destino não informado.' }, { status: 400 });
    }

    const { data: targetProfile, error: targetError } = await supabaseAdmin
      .from('usuarios')
      .select('id, conta, nome, status, supabase_user_id')
      .eq('id', targetUserId)
      .single();

    if (targetError || !targetProfile || !targetProfile.supabase_user_id) {
      return NextResponse.json({ error: 'Usuário de destino não encontrado.' }, { status: 404 });
    }

    if (targetProfile.status !== 'ativo') {
      return NextResponse.json({ error: 'Só é possível acessar contas com status ativo.' }, { status: 400 });
    }

    const { data: authUserData, error: authUserError } = await supabaseAdmin.auth.admin.getUserById(
      targetProfile.supabase_user_id
    );

    const targetEmail =
      authUserData?.user?.email ||
      `${String(targetProfile.conta || '').toLowerCase().replace(/\s+/g, '')}@proconsig.system`;

    if (authUserError && !targetProfile.conta) {
      return NextResponse.json({ error: 'Conta de autenticação não localizada.' }, { status: 404 });
    }

    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: targetEmail
    });

    if (linkError || !linkData?.properties?.hashed_token) {
      return NextResponse.json(
        { error: linkError?.message || 'Não foi possível gerar o acesso temporário.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      hashed_token: linkData.properties.hashed_token,
      email: targetEmail
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Erro interno ao trocar de usuário.' }, { status: 500 });
  }
}

