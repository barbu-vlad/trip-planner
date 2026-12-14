#!/bin/bash
# Smoke test for the NestJS API against the scratch postgres (app on 4100).
B=http://localhost:4100/api
D=/tmp/nest-smoke
mkdir -p $D

echo "== login =="
curl -s -X POST $B/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"testpass"}' -o $D/login.json
node -pe 'const j=JSON.parse(require("fs").readFileSync("/tmp/nest-smoke/login.json")); require("fs").writeFileSync("/tmp/nest-smoke/token", j.token); "user: "+j.user.username+" role: "+j.user.role'
TOK=$(cat /tmp/nest-smoke/token)
echo "token saved: ${#TOK} chars"

echo "== trips admin =="
curl -s $B/trips -H "Authorization: Bearer $TOK" -o $D/trips.json
node -pe 'JSON.parse(require("fs").readFileSync("/tmp/nest-smoke/trips.json")).map(t=>t.slug+" ("+(t.assigned_users||[]).length+" users)").join(", ")'

echo "== accommodations =="
curl -s $B/trips/scotland/accommodations -H "Authorization: Bearer $TOK" -o $D/acc.json
node -pe 'const j=JSON.parse(require("fs").readFileSync("/tmp/nest-smoke/acc.json")); "count: "+j.length+" | first: "+j[0].name+" | assignments array: "+Array.isArray(j[0].assignments)+" | payers array: "+Array.isArray(j[0].payers)'

echo "== flights =="
curl -s $B/trips/scotland/flights -H "Authorization: Bearer $TOK" -o $D/fl.json
node -pe 'const j=JSON.parse(require("fs").readFileSync("/tmp/nest-smoke/fl.json")); "count: "+j.length+" | "+j.map(f=>f.code).join(",")'

echo "== activities count =="
curl -s $B/trips/scotland/activities -H "Authorization: Bearer $TOK" -o $D/act.json
node -pe 'JSON.parse(require("fs").readFileSync("/tmp/nest-smoke/act.json")).length'

echo "== summary =="
curl -s $B/trips/scotland/summary -H "Authorization: Bearer $TOK" -o $D/sum.json
node -pe 'const j=JSON.parse(require("fs").readFileSync("/tmp/nest-smoke/sum.json")); "total: "+j.total_ron+" | per person: "+j.per_person_ron+" | participants: "+j.participants'

echo "== bad login (expect 401) =="
curl -s -w " [%{http_code}]\n" -X POST $B/auth/login -H 'Content-Type: application/json' -d '{"username":"admin","password":"wrong"}'

echo "== anonymous content (expect 401) =="
curl -s -w " [%{http_code}]\n" $B/trips/scotland/flights

echo "== unknown trip (expect 404) =="
curl -s -w " [%{http_code}]\n" $B/trips/nope/flights -H "Authorization: Bearer $TOK"

echo "== CRUD: create activity =="
curl -s -X POST $B/trips/scotland/activities -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' \
  -d '{"title":"Smoke test activity","activity_date":"2027-05-15","cost_ron":"123.45","category":"activity"}' -o $D/new.json
node -pe 'const j=JSON.parse(require("fs").readFileSync("/tmp/nest-smoke/new.json")); require("fs").writeFileSync("/tmp/nest-smoke/newid", String(j.id)); "id: "+j.id+" | title: "+j.title+" | cost_ron: "+j.cost_ron'
NEWID=$(cat /tmp/nest-smoke/newid)

echo "== CRUD: update =="
curl -s -X PUT $B/trips/scotland/activities/$NEWID -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' \
  -d '{"title":"Smoke test v2"}' -o $D/upd.json
node -pe 'const j=JSON.parse(require("fs").readFileSync("/tmp/nest-smoke/upd.json")); "title: "+j.title+" | updated_by: "+j.updated_by+" | updated_at set: "+!!j.updated_at'

echo "== CRUD: assignments =="
curl -s $B/admin/users -H "Authorization: Bearer $TOK" -o $D/users.json
node -pe 'const j=JSON.parse(require("fs").readFileSync("/tmp/nest-smoke/users.json")); require("fs").writeFileSync("/tmp/nest-smoke/adminid", String(j.find(u=>u.username==="admin").id)); "admin id written"'
ADMINID=$(cat /tmp/nest-smoke/adminid)
curl -s -X PUT $B/trips/scotland/activities/$NEWID/assignments -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' \
  -d "{\"assignments\":[{\"userId\":$ADMINID,\"costRon\":50}]}"
echo
curl -s $B/trips/scotland/activities -H "Authorization: Bearer $TOK" -o $D/act2.json
node -pe 'const j=JSON.parse(require("fs").readFileSync("/tmp/nest-smoke/act2.json")).find(x=>x.id===Number(require("fs").readFileSync("/tmp/nest-smoke/newid"))); "assigned to: "+j.assignments.map(a=>a.fullName+"="+a.cost_ron).join(",")'

echo "== CRUD: payers =="
curl -s -X PUT $B/trips/scotland/activities/$NEWID/payers -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' \
  -d "{\"payers\":[{\"userId\":$ADMINID,\"paidRon\":123.45}]}"
echo

echo "== CRUD: delete =="
curl -s -X DELETE $B/trips/scotland/activities/$NEWID -H "Authorization: Bearer $TOK"
echo
echo "get after delete (expect 404):"
curl -s -w " [%{http_code}]\n" $B/trips/scotland/activities/$NEWID -H "Authorization: Bearer $TOK"

echo "== admin: audit log =="
curl -s "$B/admin/audit?limit=12" -H "Authorization: Bearer $TOK" -o $D/audit.json
node -pe 'JSON.parse(require("fs").readFileSync("/tmp/nest-smoke/audit.json")).map(e=>e.action+":"+e.entity).join(" | ")'

echo "== admin guard: anonymous (expect 401) =="
curl -s -w " [%{http_code}]\n" $B/admin/users

echo "== webauthn signup options =="
curl -s -X POST $B/auth/signup -H 'Content-Type: application/json' \
  -d '{"username":"smoketest","firstName":"Smoke","lastName":"Test"}' -o $D/wa.json
node -pe 'const j=JSON.parse(require("fs").readFileSync("/tmp/nest-smoke/wa.json")); "registrationId: "+!!j.registrationId+" | challenge: "+!!j.options.challenge'

echo "== passkey login options unknown user (expect 404) =="
curl -s -w " [%{http_code}]\n" -X POST $B/auth/passkey/login/options -H 'Content-Type: application/json' -d '{"username":"nobody"}'

echo "== health =="
curl -s $B/health
echo