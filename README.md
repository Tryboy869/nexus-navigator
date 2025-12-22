# Nexus Navigator v0.1.0-beta

**Votre IA, partout sur le web**

Navigation web intelligente par conversation. Automatisez vos tâches web en langage naturel.

## Fonctionnalités

- **Navigation web intelligente** : L'IA navigue réellement sur les sites web
- **BYOK (Bring Your Own Key)** : Utilisez votre propre clé API (Groq, OpenAI, Anthropic)
- **User-Managed Auth** : Vous vous connectez vous-même, l'IA ne touche jamais vos credentials
- **Workflows automatisés** : Recherche, navigation, extraction de données
- **100% Gratuit** : Beta gratuite pour tous

## Installation

### Option 1 : Docker (Recommandé pour Production)

**Prérequis** : Docker installé

```bash
# 1. Cloner le projet
git clone https://github.com/votre-repo/nexus-navigator.git
cd nexus-navigator

# 2. Configurer environnement
cp .env.example .env
# Éditer .env avec vos secrets

# 3. Build et démarrer
docker-compose up
```

Accès : `http://localhost:3000`

**Voir le guide complet** : [DOCKER.md](./DOCKER.md)

### Option 2 : Installation Native

**Prérequis** : Node.js 18+ installé

```bash
# 1. Cloner le projet
git clone https://github.com/votre-repo/nexus-navigator.git
cd nexus-navigator

# 2. Installer dépendances
npm install

# 3. Installer Playwright Browser
npm run install-browser

# 4. Configuration
cp .env.example .env
# Éditer .env avec vos secrets

# 5. Lancer le serveur
npm start
```

Le serveur démarre sur `http://localhost:3000`

**Note** : L'installation native peut échouer sur certaines plateformes (Render Free Tier). Utilisez Docker dans ce cas.

## Utilisation

### 1. Créer un compte

- Ouvrir `http://localhost:3000`
- Cliquer sur "Créer un compte"
- Entrer email et mot de passe

### 2. Configurer un API Provider (BYOK)

- Aller dans Configuration
- Choisir un provider (Groq recommandé - gratuit)
- Entrer votre clé API
- Spécifier le modèle (ex: `llama-3.3-70b-versatile`)
- Sauvegarder

### 3. Utiliser l'assistant

Exemples de prompts :

```
"Va sur GitHub et trouve le lien Sign In"
"Recherche Python tutorials sur Google"
"Va sur Stack Overflow et cherche des questions React"
```

### 4. Authentification sur sites

Quand l'IA détecte un besoin d'authentification :

1. L'IA ouvre le site dans un navigateur visible
2. Vous vous connectez manuellement
3. Vous cliquez "Continuer" dans Nexus Navigator
4. L'IA reprend avec votre session active
5. Session sauvegardée pour futurs workflows

## API Providers Supportés

### Groq (Recommandé - Gratuit)

- Provider: `groq`
- API Endpoint: Automatique
- Modèle: `llama-3.3-70b-versatile`
- Obtenir clé : https://console.groq.com

### OpenAI

- Provider: `openai`
- Modèle: `gpt-4o` ou `gpt-4o-mini`
- Obtenir clé : https://platform.openai.com

### Anthropic

- Provider: `anthropic`
- Modèle: `claude-3.5-sonnet`
- Obtenir clé : https://console.anthropic.com

## Dashboard Admin

Accès monitoring et logs : `http://localhost:3000/admin.html`

Entrer votre `ADMIN_KEY` (définie dans `.env`)

Fonctionnalités :
- Statistiques en temps réel
- Logs de sécurité
- Erreurs
- Rate limiting

## Architecture

```
nexus-navigator/
├── api.js                  # API Gateway (Security + Logging)
├── server.js               # Backend complet (DB + Playwright)
├── index.html              # Page login/inscription
├── dashboard.html          # Interface principale
├── admin.html              # Dashboard admin
├── package.json
├── .env.example
├── .gitignore
├── logs/                   # Logs (auto-créé)
├── data/                   # Database SQLite (auto-créé)
└── browser_profiles/       # Sessions navigateur (auto-créé)
```

## Déploiement Production

### Render (Recommandé avec Docker)

**Important** : Render Free Tier nécessite Docker pour Playwright.

```bash
# 1. S'assurer que Dockerfile est présent (déjà inclus)
ls Dockerfile

# 2. Push sur GitHub
git add .
git commit -m "Deploy to Render"
git push
```

**3. Configuration Render** :
1. Dashboard → New → Web Service
2. Connecter le repo GitHub
3. Render détecte automatiquement Docker
4. Instance Type : **Free**

**4. Variables d'environnement** :
```
JWT_SECRET=votre_secret_32_chars_minimum
ADMIN_KEY=votre_admin_key
NODE_ENV=production
BROWSER_HEADLESS=true
```

**5. Déployer** : Cliquer "Create Web Service"

**Voir le guide complet** : [DOCKER.md](./DOCKER.md)

### Railway

```bash
railway login
railway init
railway variables set JWT_SECRET="votre_secret"
railway variables set ADMIN_KEY="votre_admin_key"
railway variables set NODE_ENV="production"
railway variables set BROWSER_HEADLESS="true"
railway up
```

Railway détecte automatiquement le Dockerfile.

## Sécurité

- Rate limiting : 100 req/15min par IP
- Validation automatique des inputs
- Détection SQL injection et XSS
- Logs de tous les événements
- Pas de stockage de credentials utilisateur

## Support

- Email : support@nexusnavigator.app
- GitHub Issues : https://github.com/votre-repo/nexus-navigator/issues

## Licence

MIT License - Version Beta v0.1.0

---

**Nexus Navigator** - Votre IA, partout sur le web