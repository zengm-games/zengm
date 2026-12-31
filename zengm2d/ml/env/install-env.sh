#!/usr/bin/env bash
# =====================================================================
# Installation d'environnement reproductible — zengm2d/ml
#
# Cree un environnement virtuel isole et installe TensorFlow avec les
# versions verrouillees de env/requirements.lock.txt.
#
# Utilisation :
#   bash ml/env/install-env.sh
# Options :
#   --python <chemin>   interpreteur Python cible (defaut : 3.13 s'il existe)
#   --index-url <url>   miroir PyPI (defaut : miroir Aliyun, fiable ici)
# =====================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PYTHON_BIN="${PYTHON_BIN:-}"
INDEX_URL="${INDEX_URL:-https://mirrors.aliyun.com/pypi/simple/}"
VENV="$ROOT/ml/.venv"

# 1. Choix de l'interpreteur : TF 2.21 supporte Python 3.9 a 3.13.
#    Python 3.14+ n'a pas encore de wheels TensorFlow : on evite.
if [ -z "$PYTHON_BIN" ]; then
	for candidate in python3.13 python3.12 python3.11 python3.10 python3; do
		if command -v "$candidate" > /dev/null 2>&1; then
			if "$candidate" -c 'import sys; sys.exit(0 if sys.version_info < (3,14) else 1)' 2>/dev/null; then
				PYTHON_BIN="$candidate"
				break
			fi
		fi
	done
fi
if [ -z "$PYTHON_BIN" ]; then
	echo "ECHEC : aucun Python < 3.14 trouve (TensorFlow ne fournit pas de wheels 3.14)." >&2
	exit 1
fi
echo "Python cible : $PYTHON_BIN ($("$PYTHON_BIN" -V 2>&1))"

# 2. Environnement virtuel vierge (rejouable : on supprime l'existant).
if [ -d "$VENV" ]; then
	echo "Suppression de l'environnement existant : $VENV"
	rm -rf "$VENV"
fi

# 3. uv s'il est disponible (rapide et deterministe), sinon venv + pip.
if command -v uv > /dev/null 2>&1; then
	echo "> uv venv --python \"$PYTHON_BIN\" \"$VENV\""
	uv venv --python "$PYTHON_BIN" "$VENV"
	echo "> uv pip install --index-url $INDEX_URL -r env/requirements.lock.txt"
	(cd "$ROOT/ml" && UV_HTTP_TIMEOUT=900 uv pip install \
		--python "$VENV/bin/python" \
		--index-url "$INDEX_URL" \
		-r env/requirements.lock.txt)
else
	echo "> python -m venv"
	"$PYTHON_BIN" -m venv "$VENV"
	echo "> pip install (versions verrouillees)"
	"$VENV/bin/python" -m pip install --upgrade pip > /dev/null
	"$VENV/bin/python" -m pip install \
		--index-url "$INDEX_URL" \
		-r "$ROOT/ml/env/requirements.lock.txt"
fi

# 4. Controle d'installation : import + version, sans erreur bloquante.
echo "--- Controle d'installation ---"
"$VENV/bin/python" - <<'PYEOF'
import tensorflow as tf
import numpy as np
print(f"TensorFlow {tf.__version__} importe avec succes")
print(f"numpy {np.__version__}")
print(f"GPU detecte : {len(tf.config.list_physical_devices('GPU'))} device(s) (CPU suffisant pour ce projet)")
PYEOF
echo "Environnement pret : $VENV"
