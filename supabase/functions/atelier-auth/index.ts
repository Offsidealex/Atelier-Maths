// Atelier Maths — fonction « atelier-auth » (Supabase Edge Function, Deno)
//
// Actions élèves (sans compte connecté) :
//   verifier   { code, identifiant }             -> { etat, activation_ouverte }
//   activer    { code, identifiant, password }   -> { session, eleve }   (1re connexion / mdp réinitialisé)
//   connexion  { code, identifiant, password }   -> { session, eleve }
// Actions professeur (en-tête Authorization: Bearer <jeton du prof>) :
//   reinitialiser { eleve_id }  -> l'élève choisira un nouveau mot de passe (avatar conservé)
//   supprimer     { eleve_id }  -> supprime l'élève, son compte et son avatar
//
// Réglage du déploiement : désactiver « Verify JWT » (la fonction vérifie elle-même).

import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? SERVICE_KEY;
// Adresse technique jamais utilisée pour envoyer un e-mail.
const DOMAINE = Deno.env.get("ATM_EMAIL_DOMAINE") ?? "eleves.atelier-maths.invalid";
const ESSAIS_MAX = 5;
const BLOCAGE_MINUTES = 5;

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

class Refus extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const reponse = (corps: unknown, status = 200) =>
  new Response(JSON.stringify(corps), { status, headers: { ...cors, "Content-Type": "application/json" } });

const nettoie = (v: unknown, max: number) =>
  String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, max);

function verifieMotDePasse(p: unknown): string {
  const mdp = String(p ?? "");
  if (mdp.length < 6) throw new Refus("Ton mot de passe doit contenir au moins 6 caractères.");
  if (mdp.length > 72) throw new Refus("Ton mot de passe est trop long (72 caractères maximum).");
  return mdp;
}

type Eleve = {
  id: string; classe_id: string; identifiant: string; user_id: string | null;
  mdp_a_refaire: boolean; echecs: number; bloque_jusqua: string | null;
};

async function trouveEleve(body: Record<string, unknown>) {
  const code = nettoie(body.code, 12), identifiant = nettoie(body.identifiant, 7);
  const inconnu = new Refus("Code classe ou identifiant inconnu. Vérifie ta fiche.", 404);
  if (!code || !identifiant) throw inconnu;
  const { data: classe, error: e1 } = await admin.from("atm_classes")
    .select("id, activation_ouverte").eq("code", code).maybeSingle();
  if (e1) throw e1;
  if (!classe) throw inconnu;
  const { data: eleve, error: e2 } = await admin.from("atm_eleves")
    .select("id, classe_id, identifiant, user_id, mdp_a_refaire, echecs, bloque_jusqua")
    .eq("classe_id", classe.id).eq("identifiant", identifiant).maybeSingle();
  if (e2) throw e2;
  if (!eleve) throw inconnu;
  return { classe, eleve: eleve as Eleve };
}

const etatDe = (e: Eleve) => (!e.user_id || e.mdp_a_refaire ? "a_activer" : "actif");

async function ouvreSession(email: string, password: string) {
  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) return null;
  const s = data.session;
  return {
    access_token: s.access_token, refresh_token: s.refresh_token, token_type: s.token_type,
    expires_in: s.expires_in, expires_at: s.expires_at ?? Math.floor(Date.now() / 1000) + s.expires_in,
  };
}

const profilEleve = (e: Eleve) => ({ id: e.id, identifiant: e.identifiant, classe: e.classe_id });

async function verifier(body: Record<string, unknown>) {
  const { classe, eleve } = await trouveEleve(body);
  return { etat: etatDe(eleve), activation_ouverte: classe.activation_ouverte };
}

async function activer(body: Record<string, unknown>) {
  const password = verifieMotDePasse(body.password);
  const { classe, eleve } = await trouveEleve(body);
  if (etatDe(eleve) !== "a_activer") throw new Refus("Ce compte est déjà activé : connecte-toi avec ton mot de passe.", 409);
  if (!classe.activation_ouverte) {
    throw new Refus("La première connexion n'est pas ouverte pour ta classe. Demande à ton professeur.", 403);
  }
  let email: string;
  if (!eleve.user_id) {
    email = `${eleve.id}@${DOMAINE}`;
    const { data, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, app_metadata: { atelier_maths: "eleve" },
    });
    if (error || !data.user) throw new Refus("Création du compte impossible : " + (error?.message ?? "erreur inconnue"), 500);
    const { data: lie, error: e } = await admin.from("atm_eleves")
      .update({ user_id: data.user.id, mdp_a_refaire: false, active_le: new Date().toISOString(), echecs: 0, bloque_jusqua: null })
      .eq("id", eleve.id).is("user_id", null).select("id");
    if (e || !lie?.length) {
      await admin.auth.admin.deleteUser(data.user.id);
      throw new Refus("Ce compte vient d'être activé sur un autre poste.", 409);
    }
  } else {
    const { data, error } = await admin.auth.admin.updateUserById(eleve.user_id, { password });
    if (error || !data.user?.email) throw new Refus("Changement de mot de passe impossible.", 500);
    email = data.user.email;
    const { error: e } = await admin.from("atm_eleves")
      .update({ mdp_a_refaire: false, echecs: 0, bloque_jusqua: null }).eq("id", eleve.id);
    if (e) throw e;
  }
  const session = await ouvreSession(email, password);
  if (!session) throw new Refus("Compte activé, mais la connexion a échoué. Réessaie avec ton mot de passe.", 500);
  return { session, eleve: profilEleve(eleve) };
}

async function connexion(body: Record<string, unknown>) {
  const password = String(body.password ?? "");
  const { eleve } = await trouveEleve(body);
  if (etatDe(eleve) !== "actif") throw new Refus("Première connexion : choisis d'abord ton mot de passe.", 409);
  if (eleve.bloque_jusqua && new Date(eleve.bloque_jusqua) > new Date()) {
    throw new Refus(`Trop d'essais. Attends ${BLOCAGE_MINUTES} minutes ou demande à ton professeur.`, 429);
  }
  const { data: u, error } = await admin.auth.admin.getUserById(eleve.user_id!);
  if (error || !u.user?.email) throw new Refus("Compte introuvable. Demande à ton professeur.", 500);
  const session = await ouvreSession(u.user.email, password);
  if (!session) {
    const echecs = eleve.echecs + 1;
    const bloque = echecs >= ESSAIS_MAX;
    await admin.from("atm_eleves").update({
      echecs: bloque ? 0 : echecs,
      bloque_jusqua: bloque ? new Date(Date.now() + BLOCAGE_MINUTES * 60000).toISOString() : null,
    }).eq("id", eleve.id);
    throw new Refus(bloque
      ? `Trop d'essais. Attends ${BLOCAGE_MINUTES} minutes ou demande à ton professeur.`
      : "Mot de passe incorrect.", 401);
  }
  if (eleve.echecs || eleve.bloque_jusqua) {
    await admin.from("atm_eleves").update({ echecs: 0, bloque_jusqua: null }).eq("id", eleve.id);
  }
  return { session, eleve: profilEleve(eleve) };
}

async function exigeProf(req: Request) {
  const jeton = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data, error } = await admin.auth.getUser(jeton);
  if (error || !data.user) throw new Refus("Connexion professeur requise.", 401);
  const { data: prof } = await admin.from("atm_profs").select("user_id").eq("user_id", data.user.id).maybeSingle();
  if (!prof) throw new Refus("Réservé aux professeurs.", 403);
}

async function eleveParId(id: unknown) {
  const { data, error } = await admin.from("atm_eleves").select("id, user_id").eq("id", String(id ?? "")).maybeSingle();
  if (error) throw error;
  if (!data) throw new Refus("Élève introuvable.", 404);
  return data;
}

async function reinitialiser(req: Request, body: Record<string, unknown>) {
  await exigeProf(req);
  const eleve = await eleveParId(body.eleve_id);
  const { error } = await admin.from("atm_eleves")
    .update({ mdp_a_refaire: !!eleve.user_id, echecs: 0, bloque_jusqua: null }).eq("id", eleve.id);
  if (error) throw error;
  return { ok: true };
}

async function supprimer(req: Request, body: Record<string, unknown>) {
  await exigeProf(req);
  const eleve = await eleveParId(body.eleve_id);
  if (eleve.user_id) {
    const { error } = await admin.auth.admin.deleteUser(eleve.user_id);
    if (error) throw new Refus("Suppression du compte impossible : " + error.message, 500);
  }
  const { error } = await admin.from("atm_eleves").delete().eq("id", eleve.id);
  if (error) throw error;
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reponse({ error: "Méthode non autorisée." }, 405);
  try {
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    switch (body.action) {
      case "verifier": return reponse(await verifier(body));
      case "activer": return reponse(await activer(body));
      case "connexion": return reponse(await connexion(body));
      case "reinitialiser": return reponse(await reinitialiser(req, body));
      case "supprimer": return reponse(await supprimer(req, body));
      default: return reponse({ error: "Action inconnue." }, 400);
    }
  } catch (e) {
    if (e instanceof Refus) return reponse({ error: e.message }, e.status);
    console.error(e);
    return reponse({ error: "Erreur du serveur. Réessaie dans un instant." }, 500);
  }
});
