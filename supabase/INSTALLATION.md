# Atelier Maths — mise en place de la connexion élèves

Tout se fait dans le projet Supabase déjà utilisé (`hxfdlujpedxuumqfewvn`). Les tables sont préfixées `atm_` et ne touchent pas Activités mentales.

## 1. Base de données (2 min)
1. Supabase > **SQL Editor** > New query : colle `supabase/atelier-maths.sql`, puis **Run**.
2. **Authentication > Users > Add user** : ton e-mail + un mot de passe, coche **Auto Confirm User**.
3. Dans le SQL Editor, exécute (avec ton adresse) :
   ```sql
   insert into public.atm_profs (user_id)
   select id from auth.users where email = 'ton.adresse@exemple.fr'
   on conflict do nothing;
   ```

## 2. Fonction `atelier-auth` (3 min)
1. Supabase > **Edge Functions** > **Deploy a new function** > **Via Editor**.
2. Nom : `atelier-auth`. Colle le contenu de `supabase/functions/atelier-auth/index.ts`, puis **Deploy**.
3. Dans les réglages de la fonction, **désactive « Verify JWT »** : la fonction fait ses propres vérifications.

Si la création d'un compte élève renvoie une erreur d'adresse e-mail, ajoute un secret `ATM_EMAIL_DOMAINE` (Edge Functions > Secrets) avec un domaine qui t'appartient. Aucun e-mail n'est jamais envoyé à ces adresses techniques.

## 3. Pages (GitHub)
Remplace `avatar-prototype.html` et ajoute `prof.html` à la racine du dépôt.
- Élèves : `https://offsidealex.github.io/Atelier-Maths/avatar-prototype.html`
- Toi : `https://offsidealex.github.io/Atelier-Maths/prof.html` (la page n'est liée nulle part et elle est protégée par ton compte)

## 4. Utilisation
1. **prof.html > Importer une liste** : choisis le .xls des évaluations et vérifie les colonnes Nom / Prénom / Classe, puis **Envoyer**.
2. **Télécharge la correspondance** (le seul endroit où figurent les noms) et **imprime les fiches** à découper.
3. Le jour de la séance : **Classes et élèves**, coche **Première connexion ouverte** pour la classe. Les élèves saisissent le code classe et leur identifiant, puis choisissent leur mot de passe. **Décoche** ensuite.
4. **Mot de passe oublié** : bouton **Réinitialiser le mot de passe**. L'avatar est conservé, et l'élève en choisit un nouveau lors d'une séance où la première connexion est ouverte.
5. Après 5 mots de passe faux, le compte est bloqué 5 minutes. Une réinitialisation le débloque.

## À savoir
- **Toute la classe se connecte en même temps** : Supabase limite le nombre de connexions par minute. Si des élèves reçoivent des erreurs en rafale, augmente la limite dans **Authentication > Rate Limits** (« sign-ups and sign-ins »).
- **Lecture des .xls** : la page prof charge la bibliothèque SheetJS depuis cdn.jsdelivr.net. Si le réseau du lycée la bloque, enregistre le fichier en CSV.
- **Progression des séances** : enregistrée sur le compte de l'élève (table `atm_progression`), visible dans la colonne « Progression » de prof.html.
