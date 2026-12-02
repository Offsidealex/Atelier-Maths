const loginForm = $('login-form');
const loginButton = $('login-button');
const loginStatus = $('login-status');
const logoutButton = $('logout');
const emailInput = $('email');
const passwordInput = $('password');
const passwordConfirm = $('password-confirm');
const returnUrl = 'https://offsidealex.github.io/Atelier-Maths/atelier-python/';
const recoveryKey = 'atelier-python-recovery-user';
const callback = new URLSearchParams(location.hash.slice(1));
const callbackQuery = new URLSearchParams(location.search);
const callbackError = callback.has('error') || callbackQuery.has('error');
let activeUserId;
let authClient;
let authMode = 'login';
let authBusy = false;
let recovering = false;
const authViews = {
  login: ['Connexion à l’atelier', 'Connecte-toi avec ton adresse e-mail et ton mot de passe.', 'Se connecter'],
  signup: ['Créer un compte', 'Utilise une adresse e-mail à laquelle tu as accès. Choisis un mot de passe d’au moins 8 caractères.', 'Créer mon compte'],
  reset: ['Mot de passe oublié', 'Indique ton adresse e-mail pour recevoir un lien de réinitialisation.', 'Envoyer le lien'],
  update: ['Choisir un nouveau mot de passe', 'Saisis un nouveau mot de passe d’au moins 8 caractères.', 'Enregistrer le mot de passe']
};

function showAuthMode(mode) {
  authMode = mode;
  const [title, intro, button] = authViews[mode];
  const hasEmail = mode !== 'update';
  const hasPassword = mode !== 'reset';
  const confirmPassword = mode === 'signup' || mode === 'update';
  const isLogin = mode === 'login';
  $('auth-title').textContent = title;
  $('auth-intro').textContent = intro;
  $('email-field').hidden = !hasEmail;
  $('password-field').hidden = !hasPassword;
  $('confirm-field').hidden = !confirmPassword;
  emailInput.disabled = !hasEmail;
  passwordInput.disabled = !hasPassword;
  passwordInput.autocomplete = isLogin ? 'current-password' : 'new-password';
  passwordInput.minLength = confirmPassword ? 8 : 0;
  $('password-label').textContent = mode === 'update' ? 'Nouveau mot de passe' : 'Mot de passe';
  passwordInput.value = '';
  passwordConfirm.disabled = !confirmPassword;
  passwordConfirm.required = confirmPassword;
  passwordConfirm.value = '';
  $('show-signup').hidden = !isLogin;
  $('show-reset').hidden = !isLogin;
  $('show-login').hidden = isLogin;
  loginButton.textContent = button;
  loginStatus.textContent = '';
}

function renderSession(session) {
  const userId = session?.user?.id ?? null;
  if (activeUserId === userId) return;
  activeUserId = userId;
  $('workbench').hidden = !userId;
  $('login').hidden = Boolean(userId);
  logoutButton.hidden = !userId;
  resetProgrammes();
  switchDraft(userId);
  $('programmes').open = Boolean(userId);
}

function clearRecovery() {
  recovering = false;
  sessionStorage.removeItem(recoveryKey);
}

try {
  authClient = supabase.createClient(authConfig.url, authConfig.key, {
    auth: {storage: sessionStorage, storageKey: 'atelier-python-auth', detectSessionInUrl: true}
  });
  authClient.auth.onAuthStateChange((event, session) => {
    const userId = session?.user?.id;
    const pendingRecovery = sessionStorage.getItem(recoveryKey);
    if (userId && (event === 'PASSWORD_RECOVERY' || pendingRecovery === userId ||
        (event === 'INITIAL_SESSION' && !callbackError && callback.get('type') === 'recovery'))) {
      if (!recovering) {
        recovering = true;
        sessionStorage.setItem(recoveryKey, userId);
        renderSession(null);
        showAuthMode('update');
      }
    } else if (!recovering) {
      renderSession(session);
    } else if (event === 'SIGNED_OUT') {
      clearRecovery();
      renderSession(null);
      showAuthMode('login');
    }

    if (event === 'INITIAL_SESSION') {
      loginButton.disabled = false;
      if (callbackError || (!session && callback.has('access_token'))) {
        history.replaceState(history.state, '', location.pathname);
        loginStatus.textContent = 'Ce lien est invalide ou a expiré. Demande un nouveau lien.';
      }
    }
  });
  loginStatus.textContent = '';
} catch {
  loginStatus.textContent = 'La connexion est indisponible. Recharge la page pour réessayer.';
}

$('show-signup').onclick = () => {
  if (!authBusy) showAuthMode('signup');
};
$('show-reset').onclick = () => {
  if (!authBusy) showAuthMode('reset');
};
$('show-login').onclick = async () => {
  if (authBusy) return;
  if (recovering) {
    authBusy = true;
    try {
      const {error} = await authClient.auth.signOut({scope: 'local'});
      if (error) throw error;
      clearRecovery();
    } catch {
      loginStatus.textContent = 'Impossible de fermer cette session. Réessaie ou ferme cet onglet.';
      return;
    } finally {
      authBusy = false;
    }
  }
  showAuthMode('login');
};

function authErrorMessage(error) {
  switch (error.code) {
    case 'invalid_credentials': return 'Adresse e-mail ou mot de passe incorrect.';
    case 'email_not_confirmed': return 'Confirme ton adresse e-mail avant de te connecter.';
    case 'signup_disabled': return 'La création de comptes est désactivée pour le moment.';
    case 'over_email_send_rate_limit': return 'Trop de demandes d’e-mail. Attends un peu avant de réessayer.';
    case 'email_address_not_authorized': return 'Le service de messagerie ne peut pas envoyer de message à cette adresse.';
    case 'weak_password': return 'Choisis un mot de passe plus long et plus difficile à deviner.';
    case 'same_password': return 'Choisis un mot de passe différent de l’ancien.';
    default: return 'L’opération a échoué. Vérifie les informations ou réessaie dans un instant.';
  }
}

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!authClient || authBusy || loginButton.disabled) return;
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  const mode = authMode;
  if ((mode === 'signup' || mode === 'update') && password !== passwordConfirm.value) {
    loginStatus.textContent = 'Les deux mots de passe doivent être identiques.';
    return;
  }
  authBusy = true;
  loginButton.disabled = true;
  loginStatus.textContent = 'Traitement en cours…';
  try {
    let result;
    if (mode === 'signup') {
      result = await authClient.auth.signUp({email, password, options: {emailRedirectTo: returnUrl}});
    } else if (mode === 'reset') {
      result = await authClient.auth.resetPasswordForEmail(email, {redirectTo: returnUrl});
    } else if (mode === 'update') {
      result = await authClient.auth.updateUser({password});
    } else {
      result = await authClient.auth.signInWithPassword({email, password});
    }
    if (result.error) {
      loginStatus.textContent = authErrorMessage(result.error);
      return;
    }
    if (mode === 'update') {
      const {error} = await authClient.auth.signOut({scope: 'local'});
      if (error) {
        loginStatus.textContent = 'Mot de passe modifié. Utilise « Retour à la connexion » pour fermer cette session.';
        return;
      }
      clearRecovery();
      showAuthMode('login');
      loginStatus.textContent = 'Mot de passe modifié. Tu peux te connecter avec ton nouveau mot de passe.';
    } else if (mode === 'signup' && !result.data.session) {
      showAuthMode('login');
      loginStatus.textContent = 'Vérifie ta boîte mail et les courriers indésirables pour confirmer ton compte.';
    } else if (mode === 'reset') {
      showAuthMode('login');
      loginStatus.textContent = 'Si un compte correspond à cette adresse, tu recevras un lien de réinitialisation.';
    } else {
      loginForm.reset();
      showAuthMode('login');
    }
  } catch {
    loginStatus.textContent = 'Le service est indisponible. Vérifie ta connexion Internet.';
  } finally {
    authBusy = false;
    loginButton.disabled = false;
  }
});

logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try {
    const {error} = await authClient.auth.signOut({scope: 'local'});
    if (error) throw error;
  } catch {
    $('status').textContent = 'Déconnexion impossible. Réessaie ou ferme cet onglet.';
  } finally {
    logoutButton.disabled = false;
  }
});
