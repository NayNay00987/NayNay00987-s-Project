# Espace interne JCI El Menzah — version connectée (PWA)

Application web (Vue 3) connectée à une base de données centrale (Supabase / PostgreSQL),
installable sur téléphone sans passer par les stores.

## Contenu du dossier
| Fichier | Rôle |
|---|---|
| `index.html` | **Application complète** : HTML, CSS et JavaScript dans un seul fichier, en 3 sections clairement séparées (repères `1. HTML`, `2. CSS`, `3. JAVASCRIPT`) |
| `separe/` | La même application en **fichiers séparés** : `index.html`, `style.css`, `app.js` (+ fichiers PWA) |
| `schema.sql` | Base de données + droits par poste (à exécuter dans Supabase) |
| `manifest.webmanifest`, `sw.js`, `icon-192.png`, `icon-512.png` | Rend l'application installable |

## Mise en route (≈ 30 minutes)
1. **Créer un projet Supabase** (supabase.com), région Europe de préférence.
2. **Base de données** : menu *SQL Editor* → *New query* → coller `schema.sql` → *Run*.
3. **Authentification** (menu *Authentication*) :
   - garder l'option de confirmation d'e-mail activée ;
   - *URL Configuration* : renseigner l'adresse finale du site (étape 5) dans *Site URL* et *Redirect URLs* ;
   - traduire les modèles d'e-mails en français ;
   - pour un usage réel, configurer un service d'envoi d'e-mails (SMTP) : l'envoi par défaut est limité.
4. **Clés** : *Project Settings → API* → copier *Project URL* et la clé **anon public**, puis les coller en haut de la section JavaScript de `index.html` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`).
   Ne jamais utiliser ni publier la clé `service_role`.
5. **Mettre en ligne** le dossier (HTTPS obligatoire pour l'installation) : Netlify, Vercel, Cloudflare Pages ou GitHub Pages. Glisser-déposer le dossier suffit.
6. **Premier administrateur** : créer votre compte dans l'application, confirmer l'e-mail, puis exécuter dans le *SQL Editor* :
   `update public.profiles set role = 'admin', status = 'active' where email = 'votre@email.tn';`
   Ensuite, le Président et le VP Formation valident les nouvelles demandes, et le Président attribue les rôles.
7. **Installer sur téléphone** : Android (Chrome) → menu ⋮ → *Installer l'application* ; iPhone (Safari) → *Partager* → *Sur l'écran d'accueil*.

## Ce qui fonctionne dans cette version
Connexion par e-mail, téléphone ou pseudo · inscription avec e-mail de confirmation et validation par le bureau ·
mot de passe oublié par e-mail · annonces · formations et inscriptions · initiatives et tâches par sous-comité ·
annuaire (sans CIN, date de naissance sans l'année) · messagerie instantanée · profil modifiable (téléphone, adresse,
code postal, photo, mot de passe) · gestion des demandes et des rôles · droits par poste appliqués côté serveur.

## Pas encore repris du prototype
Finances (dépenses, revenus, cotisations, tarifs, cotisation au Bureau national), documents avec approbation,
organigramme, délégations, intérim du Past Président, commissaires aux comptes, nomination des directeurs d'action,
rattachement des conseillers locaux, modification complète d'un membre par l'administrateur.
La question de sécurité est remplacée par la réinitialisation par e-mail, plus sûre.

## Points de vigilance
- **Connexion par pseudo ou téléphone** : la fonction `login_email` renvoie l'e-mail associé à un pseudo ou numéro valide. Pour une version de production, la remplacer par une fonction serveur (Edge Function) qui ne divulgue pas l'e-mail.
- **Données personnelles** (CIN, naissance, adresse) : le CIN et la date de naissance complète sont dans une table séparée, lisible seulement par le titulaire et ceux qui valident les comptes. Vérifier les obligations légales applicables (loi tunisienne sur la protection des données, autorité INPDP) et prévoir un consentement.
- Les messages ne sont pas chiffrés de bout en bout : ne pas y échanger de données sensibles.
- Hors connexion, l'application ne fonctionne pas (les données restent en ligne).
