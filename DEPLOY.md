# Guide de Déploiement - Nexus Navigator v0.1.0-beta

## Checklist Pré-Déploiement

- [ ] `.env` configuré avec JWT_SECRET et ADMIN_KEY forts
- [ ] Tests de sécurité passés (`npm test`)
- [ ] Browser Playwright installé (`npm run install-browser`)
- [ ] Logs créés automatiquement (dossier `logs/`)
- [ ] Base de données testée localement

## Option 2 : Railway avec Docker

Railway supporte Docker nativement !

### 1. Installation Railway CLI

```bash
npm install -g @railway/cli
railway login
```

### 2. Initialiser le projet

```bash
railway init
```

Choisir "Create new project"

### 3. Variables d'environnement

```bash
railway variables set JWT_SECRET="votre_secret_32_chars"
railway variables set ADMIN_KEY="votre_admin_key"
railway variables set NODE_ENV="production"
railway variables set BROWSER_HEADLESS="true"
railway variables set PORT="3000"
```

### 4. Déployer

```bash
railway up
```

Railway détecte le `Dockerfile` et build automatiquement.

### 5. Obtenir l'URL

```bash
railway domain
```

Railway génère automatiquement un domaine : `https://nexus-navigator-production.up.railway.app`

### Notes Railway

- **Avantages** : Déploiement instantané, logs intégrés, scaling auto, Docker natif
- **Limites** : $5/mois après essai gratuit ($5 offerts au départ)
- **Playwright** : ✅ Fonctionne nativement avec Docker (pas de configuration supplémentaire)

---

## Option 1 : Render avec Docker (Recommandé - Free Tier)

**IMPORTANT** : Render Free Tier nécessite Docker pour Playwright. Sans Docker, le build échoue.

### 1. Préparer le repo

Votre `Dockerfile` doit être à la racine (c'est déjà le cas).

```bash
# Vérifier présence du Dockerfile
ls Dockerfile  # doit exister

# Commit et push
git add .
git commit -m "Deploy with Docker"
git push
```

### 2. Créer Web Service sur Render

- Dashboard → New → Web Service
- Connecter repo GitHub
- **Render détecte automatiquement le Dockerfile** ✅

### 3. Configuration

**Environment** : Docker (auto-détecté)

**Instance Type** : Free

**Build Command** : (vide - Docker gère tout)

**Start Command** : (vide - défini dans Dockerfile)

### 4. Variables d'environnement

Dans Render Dashboard → Environment :

```
JWT_SECRET=votre_secret_production_32_chars
ADMIN_KEY=votre_admin_key_production
NODE_ENV=production
BROWSER_HEADLESS=true
PORT=3000
```

**Générer secrets sécurisés** :
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 5. Déployer

Cliquer sur "Create Web Service"

Render va :
1. Build l'image Docker (~5-10min au premier build)
2. Installer Playwright avec toutes dépendances système ✅
3. Démarrer le service

**URL** : `https://nexus-navigator.onrender.com`

### 6. Vérifier

```bash
curl https://nexus-navigator.onrender.com/api/health
```

Réponse attendue :
```json
{"success": true, "status": "healthy"}
```

### Notes Render

- **Avantages** : Plan gratuit permanent, Docker natif, SSL auto
- **Limites** : 
  - Service s'endort après 15min inactivité (plan gratuit)
  - Premier build ~5-10min (Playwright ~200MB)
  - Builds suivants plus rapides (cache Docker)
- **Playwright** : ✅ Fonctionne parfaitement avec Docker

---

## Option 3 : Vercel (Frontend uniquement)

**ATTENTION** : Vercel est pour le frontend uniquement. Le backend Node.js avec Playwright ne fonctionne PAS sur Vercel.

Si vous voulez utiliser Vercel :

1. Déployer **backend séparé** sur Railway/Render
2. Déployer **frontend uniquement** sur Vercel
3. Modifier les appels API dans le frontend pour pointer vers l'URL backend

**Non recommandé pour ce projet** car Nexus Navigator nécessite backend + Playwright.

---

## Option 4 : VPS (DigitalOcean, Linode, AWS EC2)

### 1. Créer un Droplet/VPS

- Ubuntu 22.04 LTS
- Minimum 2GB RAM (Playwright nécessite ressources)
- SSH configuré

### 2. Connexion SSH

```bash
ssh root@votre_ip
```

### 3. Installation Node.js

```bash
curl -fsSL https://deb.nodesource.com/setup_18.x | bash -
apt-get install -y nodejs
```

### 4. Installer dépendances Playwright

```bash
apt-get update
apt-get install -y \
  libnss3 \
  libnspr4 \
  libatk1.0-0 \
  libatk-bridge2.0-0 \
  libcups2 \
  libdrm2 \
  libxkbcommon0 \
  libxcomposite1 \
  libxdamage1 \
  libxfixes3 \
  libxrandr2 \
  libgbm1 \
  libasound2
```

### 5. Cloner le projet

```bash
cd /var/www
git clone https://github.com/votre-repo/nexus-navigator.git
cd nexus-navigator
```

### 6. Installer dépendances

```bash
npm install
npx playwright install chromium
```

### 7. Configurer `.env`

```bash
nano .env
```

Coller votre configuration production

### 8. Installer PM2 (Process Manager)

```bash
npm install -g pm2
pm2 start api.js --name nexus-navigator
pm2 startup
pm2 save
```

### 9. Configurer Nginx (optionnel mais recommandé)

```bash
apt-get install nginx

# Créer config
nano /etc/nginx/sites-available/nexus-navigator
```

Configuration Nginx :

```nginx
server {
    listen 80;
    server_name votre-domaine.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Activer :

```bash
ln -s /etc/nginx/sites-available/nexus-navigator /etc/nginx/sites-enabled/
nginx -t
systemctl restart nginx
```

### 10. SSL avec Let's Encrypt

```bash
apt-get install certbot python3-certbot-nginx
certbot --nginx -d votre-domaine.com
```

---

## Monitoring Post-Déploiement

### 1. Vérifier santé du service

```bash
curl https://votre-url.com/api/health
```

Réponse attendue :
```json
{
  "success": true,
  "status": "healthy",
  "database": "connected",
  "timestamp": 1234567890
}
```

### 2. Accéder aux logs

**Railway** :
```bash
railway logs
```

**Render** :
Dashboard → Logs

**VPS** :
```bash
pm2 logs nexus-navigator
# ou
tail -f logs/api-*.log
```

### 3. Dashboard Admin

Accéder à `https://votre-url.com/admin.html`

Entrer votre ADMIN_KEY

Vérifier :
- Stats 24h
- Erreurs
- Logs sécurité
- Rate limiting

---

## Troubleshooting

### Erreur : Browser not found

**Solution** :
```bash
npx playwright install chromium
```

### Erreur : Database locked

**Solution** :
```bash
# Vérifier que le dossier data/ existe
mkdir -p data

# Permissions
chmod 755 data/
```

### Erreur : Rate limit trop strict

**Solution** : Ajuster dans `.env`
```
RATE_LIMIT_REQUESTS=200
RATE_LIMIT_WINDOW_MS=900000
```

### Service lent au démarrage (Render)

**Normal** : Render plan gratuit s'endort après 15min inactivité.

**Solutions** :
- Upgrader vers plan payant ($7/mois)
- Utiliser un service de ping (UptimeRobot) pour garder actif

---

## Sécurité Production

### 1. Variables d'environnement

**JAMAIS commiter .env dans Git**

Utiliser des secrets forts :

```bash
# Générer JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Générer ADMIN_KEY
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 2. Rate Limiting

Ajuster selon votre trafic attendu :

- **Petit site** : 100 req/15min (défaut)
- **Site moyen** : 200 req/15min
- **Gros site** : 500 req/15min

### 3. Backup Database

**Automatique** (Cron job) :

```bash
# Sur VPS
crontab -e

# Ajouter backup quotidien à 2h du matin
0 2 * * * tar -czf /backups/nexus-$(date +\%Y\%m\%d).tar.gz /var/www/nexus-navigator/data/
```

**Railway/Render** : Backup manuel via CLI ou dashboard

---

## Coûts Estimés

| Plateforme | Plan Gratuit | Plan Payant | Recommandé pour |
|------------|--------------|-------------|-----------------|
| Railway | $5 offerts/mois | $5/mois | MVP, tests |
| Render | Permanent | $7/mois | Production stable |
| DigitalOcean | Non | $6/mois (droplet) | Contrôle total |
| Vercel | Non compatible | - | Frontend uniquement |

---

## Support Déploiement

Si problème de déploiement :

1. Vérifier logs : `railway logs` ou Render Dashboard
2. Tester en local : `npm start`
3. Vérifier variables d'environnement
4. Consulter GitHub Issues : https://github.com/votre-repo/issues

---

**Nexus Navigator v0.1.0-beta** - Ready for Production