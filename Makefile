.PHONY: help up down logs install dev test-data monitor clean ps

help:
	@echo "PostgreSQL CDC Pipeline - Available Commands"
	@echo ""
	@echo "  make up          - Start all Docker services"
	@echo "  make down        - Stop all Docker services"
	@echo "  make ps          - Show running containers"
	@echo "  make logs        - Follow all service logs"
	@echo "  make install     - Install Node dependencies"
	@echo "  make dev         - Start producer and consumer"
	@echo "  make producer    - Start CDC producer only"
	@echo "  make consumer    - Start CDC consumer only"
	@echo "  make test-data   - Generate test data"
	@echo "  make monitor     - Run monitoring script"
	@echo "  make clean       - Stop services and remove volumes"
	@echo ""

up:
	docker-compose up -d
	@echo "✓ Services started"
	@echo "  PostgreSQL: localhost:5432"
	@echo "  Elasticsearch: localhost:9200"
	@echo "  Kibana: localhost:5601"
	@echo "  Kafka: localhost:9092"

down:
	docker-compose down

ps:
	docker-compose ps

logs:
	docker-compose logs -f

install:
	npm install

dev: install
	npm run dev

producer: install
	npm run producer

consumer: install
	npm run consumer

test-data: install
	npm run test:data

monitor: install
	npm run monitor

clean:
	docker-compose down -v
	rm -rf node_modules
	@echo "✓ Cleaned up"

pg-shell:
	docker-compose exec postgres psql -U postgres -d cdc_db

kafka-topics:
	docker-compose exec kafka kafka-topics --bootstrap-server localhost:9092 --list

es-status:
	curl -s http://localhost:9200 | jq .

pg-replication-status:
	docker-compose exec postgres psql -U postgres -d cdc_db -c \
		"SELECT slot_name, slot_type, confirmed_flush_lsn FROM pg_replication_slots;"

reset-db:
	docker-compose down -v
	docker-compose up -d postgres
	@echo "✓ Database reset"
