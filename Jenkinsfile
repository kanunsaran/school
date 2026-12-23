// Deploy อัตโนมัติบน server มหาลัย: เช็ก GitHub ทุก ~5 นาที มี commit ใหม่ใน main → build → เปิดเวอร์ชันใหม่ → ตรวจว่า API ตอบ
// (server อยู่ใน IP ภายใน GitHub ส่ง webhook เข้ามาไม่ได้ จึงใช้ pollSCM) • วิธีติดตั้ง Jenkins ดูโฟลเดอร์ jenkins/
pipeline {
  agent any
  triggers { pollSCM('H/5 * * * *') }
  options {
    disableConcurrentBuilds()
    buildDiscarder(logRotator(numToKeepStr: '20'))
    timeout(time: 30, unit: 'MINUTES')
  }
  environment { APP_DIR = '/home/project/school' }
  stages {
    stage('Pull') {
      steps { sh 'cd "$APP_DIR" && git pull --ff-only origin main && git log --oneline -1' }
    }
    // build ก่อนสลับเวอร์ชัน — build ไม่ผ่าน เว็บเดิมยังทำงานต่อ
    stage('Build') {
      steps { sh 'cd "$APP_DIR" && docker compose build backend frontend' }
    }
    stage('Deploy') {
      steps { sh 'cd "$APP_DIR" && docker compose up -d' }
    }
    // เรียก API ผ่าน nginx ของ frontend: ตอบต่ำกว่า 500 = เว็บ + backend + ฐานข้อมูลทำงาน
    stage('Check') {
      steps {
        retry(6) {
          sleep 5
          sh '''cd "$APP_DIR" && docker compose exec -T backend node -e "
            fetch('http://frontend/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
              .then((r) => { console.log('API', r.status); process.exit(r.status < 500 ? 0 : 1); })
              .catch((e) => { console.error(e.message); process.exit(1); })"'''
        }
      }
    }
  }
  post {
    success { sh 'docker image prune -f' }
    failure { sh 'cd "$APP_DIR" && docker compose ps && docker compose logs --tail=50 backend || true' }
  }
}
