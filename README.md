# Kintana AI — Plateforme d'Intelligence Artificielle & Studio Créatif

> **Plateforme d'IA souveraine et moderne conçue pour Madagascar et l'Afrique francophone.**  
> Intègre le chat multi-modèles (ChatGPT, Claude, Grok), la création de sites web interactifs, un studio vidéo motion design, un système d'IA échelonnée (Gratuit vers Gemini 4 Élite) et des paiements réels par **Mobile Money** (MVola, Airtel Money, Orange Money).

---

## Sommaire

1. [Fonctionnalités Principales](#fonctionnalités-principales)
2. [Système d'IA Échelonnée (Du Gratuit au Forfait Élite)](#système-dia-échelonnée)
3. [Architecture & Sécurité (Protection GitHub)](#architecture--sécurité)
4. [Moyens de Paiement Intégrés (Madagascar)](#moyens-de-paiement-intégrés)
5. [Installation & Démarrage Rapide](#installation--démarrage-rapide)
6. [Publication sur GitHub (Procédure Sécurisée)](#publication-sur-github)
7. [Scripts Disponibles](#scripts-disponibles)
8. [Déploiement en Production](#déploiement-en-production)

---

## Fonctionnalités Principales

- **Chat Multi-Modèles & Multi-Personas** :
  - Choix instantané de style : **Polyvalent** (style ChatGPT), **Analytique & Rédactionnel** (style Claude) ou **Direct & Vif** (style Grok).
  - Reconnaissance automatique et support complet du **Malagasy**, **Français**, **Anglais**, **Arabe**, **Chinois**, etc.
  - Recherche web en direct grâce au grounding **Google Search** en temps réel.
  - Synthèse vocale fluide (TTS) et dictée vocale pour converser à la voix.

- **Générateur de Sites Web & Applications** :
  - Création de projets complets à partir d'un simple prompt (HTML5 sémantique, Tailwind CSS, JavaScript ES6 ou React 18 CDN).
  - Prévisualisation immédiate en iframe sécurisé avec bascule Mobile / Tablette / Ordinateur.
  - Éditeur de code en direct et exportation du projet en archive **ZIP**.
  - Publication en ligne en un clic avec sous-domaine `.kintana` et domaines personnalisés.

- **Studio Vidéo Motion Design** :
  - Génération de storyboards animés complets avec scènes cinématiques, géométriques, ondes ou particules.
  - Personnalisation de la palette chromatique (#hex), du tempo et des mouvements de caméra.
  - Aperçu vidéo animé dynamique et enregistrement direct au format **WebM**.

- **Comptes Utilisateurs & PWA** :
  - Authentification sécurisée par Firebase Auth.
  - Base de données Firestore avec règles de sécurité strictes par UID.
  - Application Web Progressive (PWA) installable sur Android, iOS, Windows et macOS.

---

## Système d'IA Échelonnée

L'application intègre une **IA gratuite** accessible sans carte bancaire ni Mobile Money, qui monte automatiquement en puissance lorsque l'utilisateur choisit un forfait supérieur :

| Forfait | Tarif | Moteur IA | Niveau de Réflexion | Contexte Mémoire | Quota de Discussion |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Gratuit** | 0 Ar / 0 € | **Gemini 3.1 Flash Lite** | Minimal (Ultra-rapide) | 10 messages | 10 messages / cycle 12h |
| **Découverte** | 10 000 Ar / 2 € | **Gemini 4 Flash Hydrogen** | Low (Compréhension ++) | 20 messages | **Illimité 24/7** |
| **Essentiel** | 25 000 Ar / 5 € | **Gemini 4 Turbo Équilibré** | Medium (Multi-étapes) | 30 messages | **Illimité 24/7** |
| **Créateur Pro**| 75 000 Ar / 15 € | **Gemini 4 Deep Thinking** | High (Raisonnement profond)| 50 messages | **Illimité Prioritaire** |
| **Studio Équipe**| 195 000 Ar / 39 € | **Gemini 4 Max Enterprise** | High (Puissance Max) | 60 messages | **Illimité Haute Capacité** |

---

## Architecture & Sécurité

Ce projet est conçu pour être publié sur GitHub en toute sérénité :

1. **Zéro fuite de clés API côté client** :
   - Tous les appels vers l'API Google Gemini sont strictement orchestrés côté serveur dans `server.ts`.
   - La clé `GEMINI_API_KEY` n'est jamais exposée dans le bundle React du navigateur.

2. **Fichiers protégés via `.gitignore`** :
   - Tous les fichiers d'environnement (`.env*`) sont exclus du contrôle de version.
   - Seul le fichier modèle `.env.example` sans clé réelle est suivi.
   - Les données locales privées (`data/*.json`), les logs serveur et les dépendances `node_modules` sont strictement ignorés.

3. **Protection des routes backend** :
   - Limiteur de débit (Rate Limiter) par adresse IP avec fenêtres glissantes anti-bruteforce et anti-abus.
   - Vérification d'identité via token JWT Firebase sur les endpoints sensibles (publication de site, espace administrateur, gestion des paiements).
   - Masquage automatique des numéros de téléphone et clés privées dans les journaux d'audit serveur.

4. **Règles de sécurité Firestore** :
   - Isolation stricte des données : chaque utilisateur peut uniquement lire et écrire ses propres documents (`request.auth.uid == userId`).
   - Règles de contrôle d'accès basées sur les rôles (RBAC) pour l'administrateur.

---

## Moyens de Paiement Intégrés (Madagascar)

Kintana AI prend en charge les trois principaux opérateurs de Mobile Money malgaches :

- **MVola** (Yas / Telma · 034 / 038) : USSD direct `#111*1*2#`
- **Airtel Money** (Airtel Madagascar · 033) : USSD direct `*400#`
- **Orange Money** (Orange Madagascar · 032 / 037) : USSD direct `#144#`

### Modes de fonctionnement :
1. **Mode Transfert Manuel Vérifié (Par Défaut)** : L'utilisateur effectue un transfert direct vers le numéro marchand officiel (`0382830494`) et renseigne sa référence de transaction. L'administrateur valide la réception dans son tableau de bord sécurisé.
2. **Mode API Directe** : Prêt pour l'intégration des webhooks et API marchandes officielles dès que les contrats marchands sont activés.

---

## Installation & Démarrage Rapide

### Prérequis
- [Node.js](https://nodejs.org/) v20 ou supérieur.
- Une clé API Google Gemini (disponible gratuitement sur [Google AI Studio](https://aistudio.google.com/)).

### 1. Cloner le projet
```bash
git clone https://github.com/VOTRE_NOM_UTILISATEUR/kintana-ai.git
cd kintana-ai
```

### 2. Installer les dépendances
```bash
npm install
```

### 3. Configurer l'environnement
Copiez le fichier d'exemple et renseignez votre clé Gemini :
```bash
cp .env.example .env
```
Éditez `.env` :
```env
GEMINI_API_KEY="AIzaSy..."
PORT=3000
APP_URL="http://localhost:3000"
```

### 4. Lancer en développement
```bash
npm run dev
```
L'application démarre immédiatement sur `http://localhost:3000`.

---

## Publication sur GitHub

Pour publier ce projet sur votre compte GitHub en toute sécurité :

```bash
# 1. Initialiser le dépôt local
git init

# 2. Vérifier que les fichiers sensibles sont ignorés
git status
# Assurez-vous que .env et data/ n'apparaissent pas !

# 3. Ajouter et valider les fichiers
git add .
git commit -m "feat: initial commit Kintana AI with secure backend and tiered AI"

# 4. Lier votre dépôt distant GitHub
git remote add origin https://github.com/VOTRE_UTILISATEUR/kintana-ai.git
git branch -M main

# 5. Pousser vers GitHub
git push -u origin main
```

---

## Scripts Disponibles

- `npm run dev` : Lance le serveur de développement full-stack Express + Vite.
- `npm run build` : Compile l'application React et génère les assets PWA dans `dist/`.
- `npm run start` : Démarre le serveur en mode production (`tsx server.ts`).
- `npm run lint` : Vérifie les types TypeScript (`tsc --noEmit`).
- `npm run clean` : Nettoie les artefacts de build.

---

## Déploiement en Production

Kintana AI est une application full-stack Node.js / React prête à être déployée sur n'importe quelle plateforme moderne :

- **Google Cloud Run / VPS** : Lancez simplement `npm run build && npm start`.
- **Render / Railway** : Définissez la commande de build `npm install && npm run build` et la commande de démarrage `npm start`. Renseignez la variable d'environnement `GEMINI_API_KEY` dans les paramètres de votre hébergeur.

---

## Licence

Projet développé avec passion pour l'écosystème numérique malgache. Tous droits réservés.
