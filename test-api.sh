#!/bin/bash
# Uji API Clothsy (1 try-on) — key dibaca dari file kredensial, TIDAK PERNAH dicetak.
set -e
export SSL_CERT_FILE=/run/hatch/egress-tls/ca-bundle.pem
BASE="https://api.clothsyai.fabricvton.com/api/v1"
CRED="$HOME/workspace/research_notes/hackthefashion-2026/.credentials/clothsy.json"
ASSETS="$HOME/workspace/hackathon-hackthefashion/assets"
KEY=$(python3 -c "import json; print(json.load(open('$CRED'))['api_key'])")

# 1. Konversi webp -> jpg (max 1600px sisi panjang)
python3 - "$ASSETS" << 'EOF'
import sys
from PIL import Image
d = sys.argv[1]
for name in ("person", "garment"):
    import glob, os
    src = glob.glob(os.path.join(d, f"media-generation-test-{name}-*.webp"))[0]
    im = Image.open(src).convert("RGB")
    im.thumbnail((1600, 1600))
    out = os.path.join(d, f"test-{name}.jpg")
    im.save(out, "JPEG", quality=85)
    print(f"{name}: {out} {im.size} {os.path.getsize(out)} bytes")
EOF

# 2. Upload foto orang
PERSON_JSON=$(curl -s --ipv4 -X POST "$BASE/images" -H "Authorization: Bearer $KEY" -F "file=@$ASSETS/test-person.jpg;type=image/jpeg")
echo "upload person -> $PERSON_JSON" | sed 's/"id": "[^"]*"/"id": "img_... (disembunyikan)"/'
PERSON_ID=$(echo "$PERSON_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin)['id'])")

# 3. Upload foto pakaian
GARMENT_JSON=$(curl -s --ipv4 -X POST "$BASE/images" -H "Authorization: Bearer $KEY" -F "file=@$ASSETS/test-garment-batik.jpg;type=image/jpeg")
echo "upload garment -> $GARMENT_JSON" | sed 's/"id": "[^"]*"/"id": "img_... (disembunyikan)"/'
GARMENT_ID=$(echo "$GARMENT_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin)['id'])")

# 4. Buat try-on
IDEM=$(python3 -c "import uuid; print(uuid.uuid4())")
TRYON_JSON=$(curl -s --ipv4 -X POST "$BASE/tryons" \
  -H "Authorization: Bearer $KEY" \
  -H "Idempotency-Key: $IDEM" \
  -H "Content-Type: application/json" \
  -d "{\"personImageId\": \"$PERSON_ID\", \"garmentImageId\": \"$GARMENT_ID\", \"title\": \"Batik shirt\", \"consent\": true}")
echo "create tryon -> $TRYON_JSON"
TRYON_ID=$(echo "$TRYON_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin)['id'])")

# 5. Poll sampai selesai (maks 120 detik)
for i in $(seq 1 40); do
  sleep 3
  STATUS_JSON=$(curl -s --ipv4 "$BASE/tryons/$TRYON_ID" -H "Authorization: Bearer $KEY")
  STATUS=$(echo "$STATUS_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin).get('status','?'))" 2>/dev/null || echo "?")
  echo "poll $i: status=$STATUS"
  if [ "$STATUS" = "success" ] || [ "$STATUS" = "failed" ]; then
    echo "$STATUS_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); print('result:', {k:v for k,v in d.items() if k!='resultUrl'}); print('resultUrl present:', bool(d.get('resultUrl')))"
    echo "$STATUS_JSON" > "$ASSETS/test-tryon-result.json"
    break
  fi
done

# 6. Download hasil bila sukses
RESULT_URL=$(python3 -c "import json; print(json.load(open('$ASSETS/test-tryon-result.json')).get('resultUrl',''))" 2>/dev/null || echo "")
if [ -n "$RESULT_URL" ]; then
  curl -s --ipv4 -o "$ASSETS/test-tryon-result.jpg" "$RESULT_URL"
  python3 -c "from PIL import Image; im=Image.open('$ASSETS/test-tryon-result.jpg'); print('hasil valid:', im.format, im.size)" 
  ls -la "$ASSETS/test-tryon-result.jpg"
fi
echo "UJI SELESAI"
