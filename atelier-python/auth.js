const loginForm = $('login-form');
const loginButton = $('login-button');
const loginStatus = $('login-status');
const logoutButton = $('logout');
let activeUserId;
let authClient;

function renderSession(session) {
  const userId = session?.user?.id ?? null;
  if (activeUserId === userId) return;
  activeUserId = userId;
  $('workbench').hidden = !userId;
  $('login').hidden = Boolean(userId);
  logoutButton.hidden = !userId;
  if (!userId) loginStatus.textContent = '';
  resetProgrammes();
  switchDraft(userId);
}

try {
  authClient = supabase.createClient(authConfig.url, authConfig.key, {
    auth: {storage: sessionStorage, detectSessionInUrl: false}
  });
  authClient.auth.onAuthStateChange((_event, session) => renderSession(session));
  loginButton.disabled = false;
  loginStatus.textContent = '';
} catch {
  loginStatus.textContent = 'La connexion est indisponible. Recharge la page pour réessayer.';
}

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!authClient || loginButton.disabled) return;
  loginButton.disabled = true;
  loginStatus.textContent = 'Connexion en cours…';
  try {
    const { error } = await authClient.auth.signInWithPassword({
      email: $('email').value.trim(),
      password: $('password').value
    });
    if (error) {
      loginStatus.textContent = error.code === 'invalid_credentials'
        ? 'Adresse e-mail ou mot de passe incorrect.'
        : error.code === 'email_not_confirmed'
          ? 'Confirme ton adresse e-mail avant de te connecter.'
          : 'Connexion impossible pour le moment. Réessaie dans un instant.';
      return;
    }
    loginForm.reset();
    loginStatus.textContent = '';
  } catch {
    loginStatus.textContent = 'Connexion impossible. Vérifie ta connexion Internet.';
  } finally {
    loginButton.disabled = false;
  }
});

logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try {
    const { error } = await authClient.auth.signOut({scope: 'local'});
    if (error) throw error;
  } catch {
    $('status').textContent = 'Déconnexion impossible. Réessaie ou ferme cet onglet.';
  } finally {
    logoutButton.disabled = false;
  }
});
