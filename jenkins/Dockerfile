# Jenkins + คำสั่ง docker / docker compose (สั่ง Docker ของเครื่อง server ผ่าน docker.sock)
FROM docker:29-cli AS dockercli

FROM jenkins/jenkins:lts-jdk21
COPY --from=dockercli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=dockercli /usr/local/libexec/docker/cli-plugins /usr/local/libexec/docker/cli-plugins
