#!/bin/bash
# Uji API Clothsy lanjutan: upload pakaian + create try-on + poll.
# Key dibaca dari file kredensial, TIDAK PERNAH dicetak. ID gambar disembunyikan dari output.
set -e
export SSL_CERT_FILE=/run/hatch/egress-tls/ca-bundle.pem
BASE="https://api.clothsyai.fabricvton.com/api/v1"
CRED="$HOME/workspace/research_notes/hackthefashion-2026/.credentials/clothsy.json"
ASSETS="$HOME/workspace/hackathon-hackthefashion/assets"
KEY=$(python3 -c "import json; print(json.load(open('$CRED'))['api_key'])")
mask() { sed -E 's/"id": *"[^"]*"/"id":"<hidden>"/g; s/"resultUrl": *"[^"]*"/"resultUrl":"<hidden>"/g'; }

# Upload ulang foto orang (upload gratis; id lama tidak disimpan)
PERSON_JSON=$(curl -s --ipv4 -X POST "$BASE/images" -H "Authorization: Bearer $KEY" -F "file=@$ASSETS/test-person.jpg;type=image/jpeg")
echo "upload person -> $(echo "$PERSON_JSON" | mask)"
PERSON_ID=$(echo "$PERSON_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin)['id'])")

# Upload foto pakaian
GARMENT_JSON=$(curl -s --ipv4 -X POST "$BASE/images" -H "Authorization: Bearer $KEY" -F "file=@$ASSETS/test-garment.jpg;type=image/jpeg")
echo "upload garment -> $(echo "$GARMENT_JSON" | mask)"
GARMENT_ID=$(echo "$GARMENT_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin)['id'])")

# Buat try-on
IDEM=$(python3 -c "import uuid; print(uuid.uuid4())")
TRYON_JSON=$(curl -s --ipv4 -X POST "$BASE/tryons" \
  -H "Authorization: Bearer $KEY" \
  -H "Idempotency-Key: $IDEM" \
  -H "Content-Type: application/json" \
  -d "{\"personImageId\": \"$PERSON_ID\", \"garmentImageId\": \"$GARMENT_ID\", \"title\": \"Batik shirt\", \"consent\": true}")
echo "create tryon -> $(echo "$TRYON_JSON" | mask)"
TRYON_ID=$(echo "$TRYON_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin)['id'])")

# Poll sampai selesai (maks ~120 detik)
for i in $(seq 1 40); do
  sleep 3
  STATUS_JSON=$(curl -s --ipv4 "$BASE/tryons/$TRYON_ID" -H "Authorization: Bearer $KEY")
  STATUS=$(echo "$STATUS_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin).get('status','?'))" 2>/dev/null || echo "?")
  echo "poll $i: status=$STATUS"
  if [ "$STATUS" = "success" ] || [ "$STATUS" = "failed" ]; then
    echo "$STATUS_JSON" | mask
    echo "$STATUS_JSON" > "$ASSETS/test-tryon-result.json"
    break
  fi
done
echo "TRYON TEST SELESAI"
