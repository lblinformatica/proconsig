export function wrapEmailTemplate(bodyHtml: string): string {
  return `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1); background-color: #ffffff;">
      <!-- Top Accent Bar (Azul e Laranja) -->
      <div style="height: 5px; background: linear-gradient(90deg, #192e69 0%, #ea8508 100%);"></div>

      <!-- Header Banner -->
      <div style="background-color: #ffffff; padding: 22px 20px; text-align: center; border-bottom: 2px solid #f1f5f9;">
        <table style="margin: 0 auto; border-collapse: collapse; border: none;">
          <tr>
            <td style="padding-right: 14px; vertical-align: middle; border: none;">
              <img src="cid:branding_logo" alt="Grupo Ovale" height="44" style="height: 44px; width: auto; display: block; border: none;" />
            </td>
            <td style="padding-right: 14px; vertical-align: middle; border: none;">
              <div style="width: 1px; height: 28px; background-color: #cbd5e1;"></div>
            </td>
            <td style="text-align: left; vertical-align: middle; border: none;">
              <span style="font-size: 21px; font-weight: 800; line-height: 1.0; letter-spacing: -0.5px; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;">
                <span style="color: #ea8508;">Central</span><span style="color: #192e69;">Pagamentos</span>
              </span>
            </td>
          </tr>
        </table>
      </div>

      <!-- Content Box -->
      <div style="padding: 30px 25px; background-color: #ffffff; color: #1e293b; line-height: 1.6;">
        ${bodyHtml}
      </div>

      <!-- Footer -->
      <div style="background-color: #192e69; padding: 16px 20px; text-align: center;">
        <p style="margin: 0; font-size: 11px; color: #e2e8f0;">© 2026 Grupo Ovale - Central Pagamentos. Todos os direitos reservados.</p>
      </div>
    </div>
  `;
}

