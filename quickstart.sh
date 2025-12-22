#!/bin/bash

# quickstart.sh - NEXUS NAVIGATOR - Installation Rapide

echo "╔═══════════════════════════════════════════════╗"
echo "║  NEXUS NAVIGATOR v0.1.0-beta                  ║"
echo "║  Installation Rapide                          ║"
echo "╚═══════════════════════════════════════════════╝"
echo ""

# Vérifier Node.js
echo "[1/7] Vérification Node.js..."
if ! command -v node &> /dev/null; then
    echo "❌ Node.js n'est pas installé"
    echo "👉 Installez Node.js 18+ depuis https://nodejs.org"
    exit 1
fi

NODE_VERSION=$(node -v | cut -d'v' -f2 | cut -d'.' -f1)
if [ "$NODE_VERSION" -lt 18 ]; then
    echo "❌ Node.js version trop ancienne ($NODE_VERSION)"
    echo "👉 Installez Node.js 18+ depuis https://nodejs.org"
    exit 1
fi

echo "✅ Node.js $(node -v) détecté"
echo ""

# Installer dépendances
echo "[2/7] Installation des dépendances..."
npm install
if [ $? -ne 0 ]; then
    echo "❌ Erreur lors de l'installation des dépendances"
    exit 1
fi
echo "✅ Dépendances installées"
echo ""

# Installer Playwright
echo "[3/7] Installation Playwright Browser (peut prendre quelques minutes)..."
npx playwright install chromium
if [ $? -ne 0 ]; then
    echo "❌ Erreur lors de l'installation de Playwright"
    exit 1
fi
echo "✅ Playwright installé"
echo ""

# Créer .env si n'existe pas
echo "[4/7] Configuration environnement..."
if [ ! -f .env ]; then
    cp .env.example .env
    
    # Générer JWT_SECRET
    JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
    sed -i.bak "s/your_super_secret_jwt_key_change_this_in_production/$JWT_SECRET/" .env
    
    # Générer ADMIN_KEY
    ADMIN_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
    sed -i.bak "s/your_admin_dashboard_key_change_this/$ADMIN_KEY/" .env
    
    rm .env.bak
    
    echo "✅ Fichier .env créé avec secrets générés"
else
    echo "✅ Fichier .env existe déjà"
fi
echo ""

# Créer dossiers nécessaires
echo "[5/7] Création des dossiers..."
mkdir -p logs data browser_profiles
echo "✅ Dossiers créés"
echo ""

# Test de sécurité (optionnel)
echo "[6/7] Tests de sécurité (optionnel)..."
read -p "Lancer les tests de sécurité ? (y/N) " -n 1 -r
echo ""
if [[ $REPLY =~ ^[Yy]$ ]]; then
    echo "Démarrage du serveur pour tests..."
    npm start &
    SERVER_PID=$!
    
    sleep 5
    
    echo "Lancement des tests..."
    npm test
    
    kill $SERVER_PID
    echo "✅ Tests terminés"
else
    echo "⏭️  Tests ignorés"
fi
echo ""

# Résumé
echo "[7/7] Installation terminée !"
echo ""
echo "╔═══════════════════════════════════════════════╗"
echo "║  NEXUS NAVIGATOR - Prêt à démarrer            ║"
echo "╚═══════════════════════════════════════════════╝"
echo ""
echo "🚀 Démarrer le serveur :"
echo "   npm start"
echo ""
echo "🌐 Accès :"
echo "   http://localhost:3000"
echo ""
echo "🔐 Admin Dashboard :"
echo "   http://localhost:3000/admin.html"
echo "   Clé admin dans .env (ADMIN_KEY)"
echo ""
echo "📖 Documentation :"
echo "   README.md       - Guide utilisateur"
echo "   DEPLOY.md       - Guide déploiement"
echo ""
echo "💡 Prochaines étapes :"
echo "   1. Créer un compte"
echo "   2. Configurer un API Provider (Groq recommandé)"
echo "   3. Commencer à automatiser !"
echo ""
echo "✨ Votre IA, partout sur le web"
echo ""