/** Spanish UI copy. All user-visible strings live here. */
export const es = {
  appName: 'SM-Dashboard',
  skipToContent: 'Saltar al contenido',
  nav: {
    dashboard: 'Dashboard',
    posts: 'Publicaciones',
    accounts: 'Cuentas',
    settings: 'Ajustes',
    more: 'Más',
    main: 'Navegación principal',
    bottom: 'Navegación inferior',
  },
  topbar: {
    notifications: 'Notificaciones',
    userMenu: 'Menú de usuario',
    openSettings: 'Ajustes',
    signOut: 'Cerrar sesión',
    signOutError: 'No pudimos cerrar la sesión. Inténtalo de nuevo.',
  },
  auth: {
    login: {
      metaTitle: 'Iniciar sesión · SM-Dashboard',
      title: 'Iniciar sesión',
      submit: 'Iniciar sesión',
      noAccount: '¿Aún no tienes cuenta?',
      toRegister: 'Crear cuenta',
      sessionExpired: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
    },
    register: {
      metaTitle: 'Crear cuenta · SM-Dashboard',
      title: 'Crear cuenta',
      submit: 'Crear cuenta',
      hasAccount: '¿Ya tienes cuenta?',
      toLogin: 'Iniciar sesión',
    },
    fields: {
      email: 'Email',
      password: 'Contraseña',
      passwordHint: 'Mínimo 10 caracteres',
    },
    errors: {
      emailRequired: 'Escribe tu email.',
      emailInvalid: 'Escribe un email válido, por ejemplo nombre@dominio.com.',
      passwordRequired: 'Escribe tu contraseña.',
      passwordTooShort: 'La contraseña debe tener al menos 10 caracteres.',
      summary: 'Revisa los campos marcados.',
      emailTaken: 'Ese email ya tiene cuenta',
      invalidCredentials: 'Email o contraseña incorrectos.',
      server: 'No pudimos conectar con el servidor. Inténtalo de nuevo en unos minutos.',
    },
  },
  platforms: {
    instagram: 'Instagram',
    facebook: 'Facebook',
    x: 'X',
    linkedin: 'LinkedIn',
    tiktok: 'TikTok',
    youtube: 'YouTube',
    mock: 'Demo (mock)',
  },
  status: {
    active: 'Activa',
    syncing: 'Sincronizando…',
    needs_reconnect: 'Requiere reconexión',
    error: 'Error',
  },
  actions: {
    cancel: 'Cancelar',
    confirm: 'Confirmar',
    close: 'Cerrar',
    retry: 'Reintentar',
  },
  pages: {
    dashboard: {
      title: 'Dashboard',
      placeholder: 'El resumen de métricas aparecerá aquí.',
    },
    accounts: {
      title: 'Cuentas',
      placeholder: 'Las cuentas conectadas aparecerán aquí.',
    },
    accountDetail: {
      title: 'Detalle de cuenta',
      placeholder: 'Las series y mejores publicaciones de esta cuenta aparecerán aquí.',
    },
    posts: {
      title: 'Publicaciones',
      placeholder: 'Las publicaciones sincronizadas aparecerán aquí.',
    },
    settings: {
      title: 'Ajustes',
      placeholder: 'El perfil, la zona horaria y el tema se configurarán aquí.',
    },
  },
} as const;
