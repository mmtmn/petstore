package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	_ "github.com/lib/pq"
)

type config struct {
	Addr       string
	Database   string
	RepoRoot   string
	CorsOrigin string
}

type ownerReport struct {
	RevenueCents    int       `json:"revenueCents"`
	ExpenseCents    int       `json:"expenseCents"`
	NetCents        int       `json:"netCents"`
	EventCount      int       `json:"eventCount"`
	LateStaffEvents int       `json:"lateStaffEvents"`
	OpenMessages    int       `json:"openMessages"`
	GeneratedAt     time.Time `json:"generatedAt"`
}

type opsEvent struct {
	ID          string         `json:"id"`
	Kind        string         `json:"kind"`
	ActorRole   sql.NullString `json:"actorRole"`
	ActorName   sql.NullString `json:"actorName"`
	Severity    string         `json:"severity"`
	AmountCents int            `json:"amountCents"`
	Summary     string         `json:"summary"`
	Metadata    map[string]any `json:"metadata"`
	CreatedAt   time.Time      `json:"createdAt"`
}

type roleMessage struct {
	ID          string         `json:"id"`
	Role        string         `json:"role"`
	Title       string         `json:"title"`
	Body        string         `json:"body"`
	Status      string         `json:"status"`
	EventID     sql.NullString `json:"eventId"`
	CreatedAt   time.Time      `json:"createdAt"`
	RoutingCode string         `json:"routingCode"`
}

type subscription struct {
	ID             string         `json:"id"`
	Role           string         `json:"role"`
	DisplayName    string         `json:"displayName"`
	WhatsAppChatID sql.NullString `json:"whatsappChatId"`
	Status         string         `json:"status"`
	ActivationCode string         `json:"activationCode"`
	UpdatedAt      time.Time      `json:"updatedAt"`
}

type actor struct {
	ID      string `json:"id"`
	Role    string `json:"role"`
	Name    string `json:"name"`
	Sprite  string `json:"sprite"`
	X       int    `json:"x"`
	Y       int    `json:"y"`
	TargetX int    `json:"targetX"`
	TargetY int    `json:"targetY"`
	Status  string `json:"status"`
}

type inventoryItem struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	StockQty int    `json:"stockQty"`
	Price    int    `json:"priceCents"`
}

type simState struct {
	Report        ownerReport     `json:"report"`
	Events        []opsEvent      `json:"events"`
	Messages      []roleMessage   `json:"messages"`
	Subscriptions []subscription  `json:"subscriptions"`
	Actors        []actor         `json:"actors"`
	Inventory     []inventoryItem `json:"inventory"`
	GeneratedAt   time.Time       `json:"generatedAt"`
}

type actionRequest struct {
	Role       string `json:"role"`
	ActorName  string `json:"actorName"`
	Action     string `json:"action"`
	TargetRole string `json:"targetRole"`
	Message    string `json:"message"`
}

type server struct {
	cfg config
	db  *sql.DB
}

func main() {
	cfg := loadConfig()
	db, err := sql.Open("postgres", cfg.Database)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		log.Fatal(err)
	}

	s := &server{cfg: cfg, db: db}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", s.withCORS(s.health))
	mux.HandleFunc("GET /api/state", s.withCORS(s.state))
	mux.HandleFunc("POST /api/demo-roles", s.withCORS(s.demoRoles))
	mux.HandleFunc("POST /api/tick", s.withCORS(s.tick))
	mux.HandleFunc("POST /api/action", s.withCORS(s.action))
	mux.HandleFunc("OPTIONS /", s.withCORS(func(w http.ResponseWriter, r *http.Request) {}))

	log.Printf("sim-api listening on %s", cfg.Addr)
	log.Fatal(http.ListenAndServe(cfg.Addr, mux))
}

func loadConfig() config {
	root, _ := filepath.Abs(filepath.Join("..", ".."))
	if value := os.Getenv("PETSTORE_REPO_ROOT"); value != "" {
		root = value
	}
	port := getenv("PETSTORE_SIM_API_PORT", "8790")
	return config{
		Addr:       ":" + port,
		Database:   postgresURL(getenv("PETCARE_POSTGRES_URL", "postgres://petstore:petstore@localhost:5432/petstore")),
		RepoRoot:   root,
		CorsOrigin: getenv("PETSTORE_SIM_API_CORS_ORIGIN", "http://localhost:3000"),
	}
}

func getenv(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func postgresURL(raw string) string {
	if strings.Contains(raw, "sslmode=") {
		return raw
	}
	if strings.Contains(raw, "?") {
		return raw + "&sslmode=disable"
	}
	return raw + "?sslmode=disable"
}

func (s *server) withCORS(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", s.cfg.CorsOrigin)
		w.Header().Set("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next(w, r)
	}
}

func (s *server) health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "service": "petstore-sim-api"})
}

func (s *server) state(w http.ResponseWriter, r *http.Request) {
	limit := queryInt(r, "limit", 32)
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	report, err := s.report(ctx)
	if err != nil {
		writeError(w, err)
		return
	}
	events, err := s.events(ctx, limit)
	if err != nil {
		writeError(w, err)
		return
	}
	messages, err := s.messages(ctx, limit)
	if err != nil {
		writeError(w, err)
		return
	}
	subs, err := s.subscriptions(ctx)
	if err != nil {
		writeError(w, err)
		return
	}

	state := simState{
		Report:        report,
		Events:        events,
		Messages:      messages,
		Subscriptions: subs,
		Actors:        actors(subs, events),
		Inventory:     inventory(events),
		GeneratedAt:   time.Now().UTC(),
	}
	writeJSON(w, http.StatusOK, state)
}

func (s *server) demoRoles(w http.ResponseWriter, r *http.Request) {
	if err := s.runCLI(r.Context(), "ops-demo-roles"); err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *server) tick(w http.ResponseWriter, r *http.Request) {
	if err := s.runCLI(r.Context(), "ops-tick"); err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *server) action(w http.ResponseWriter, r *http.Request) {
	var input actionRequest
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		writeError(w, err)
		return
	}
	if input.Role == "" || input.Action == "" {
		writeError(w, errors.New("role and action are required"))
		return
	}
	args := []string{"ops-action", "--role", input.Role, "--action", input.Action}
	if input.ActorName != "" {
		args = append(args, "--actor-name", input.ActorName)
	}
	if input.TargetRole != "" {
		args = append(args, "--target-role", input.TargetRole)
	}
	if input.Message != "" {
		args = append(args, "--message", input.Message)
	}
	if err := s.runCLI(r.Context(), args...); err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *server) runCLI(ctx context.Context, args ...string) error {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "bun", append([]string{"run", "petcare", "--"}, args...)...)
	cmd.Dir = s.cfg.RepoRoot
	cmd.Env = append(os.Environ(), "PETCARE_POSTGRES_URL="+s.cfg.Database)
	output, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("petcare cli failed: %w: %s", err, strings.TrimSpace(string(output)))
	}
	return nil
}

func (s *server) report(ctx context.Context) (ownerReport, error) {
	var report ownerReport
	err := s.db.QueryRowContext(ctx, `
		SELECT
			COALESCE(SUM(CASE WHEN amount_cents > 0 THEN amount_cents ELSE 0 END), 0)::int,
			COALESCE(SUM(CASE WHEN amount_cents < 0 THEN amount_cents ELSE 0 END), 0)::int,
			COALESCE(SUM(amount_cents), 0)::int,
			COUNT(*)::int,
			COALESCE(SUM(CASE WHEN kind IN ('staff_late', 'delivery_late') THEN 1 ELSE 0 END), 0)::int,
			(SELECT COUNT(*)::int FROM ops_role_messages WHERE status = 'pending')
		FROM ops_events
	`).Scan(&report.RevenueCents, &report.ExpenseCents, &report.NetCents, &report.EventCount, &report.LateStaffEvents, &report.OpenMessages)
	report.GeneratedAt = time.Now().UTC()
	return report, err
}

func (s *server) events(ctx context.Context, limit int) ([]opsEvent, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id::text, kind, actor_role, actor_name, severity, amount_cents, summary, metadata, created_at
		FROM ops_events
		ORDER BY created_at DESC
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []opsEvent
	for rows.Next() {
		var item opsEvent
		var raw []byte
		if err := rows.Scan(&item.ID, &item.Kind, &item.ActorRole, &item.ActorName, &item.Severity, &item.AmountCents, &item.Summary, &raw, &item.CreatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(raw, &item.Metadata)
		items = append(items, item)
	}
	return items, rows.Err()
}

func (s *server) messages(ctx context.Context, limit int) ([]roleMessage, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id::text, role, title, body, status, event_id::text, created_at, routing_code
		FROM ops_role_messages
		ORDER BY created_at DESC
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []roleMessage
	for rows.Next() {
		var item roleMessage
		if err := rows.Scan(&item.ID, &item.Role, &item.Title, &item.Body, &item.Status, &item.EventID, &item.CreatedAt, &item.RoutingCode); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (s *server) subscriptions(ctx context.Context) ([]subscription, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id::text, role, display_name, whatsapp_chat_id, status, activation_code, updated_at
		FROM ops_role_subscriptions
		ORDER BY updated_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []subscription
	for rows.Next() {
		var item subscription
		if err := rows.Scan(&item.ID, &item.Role, &item.DisplayName, &item.WhatsAppChatID, &item.Status, &item.ActivationCode, &item.UpdatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func actors(subs []subscription, events []opsEvent) []actor {
	roleOrder := []string{"owner", "vet", "clerk", "delivery", "pet_owner", "pet_adopter"}
	roleNames := map[string]string{
		"owner":       "Owner",
		"vet":         "Vet",
		"clerk":       "Clerk",
		"delivery":    "Delivery",
		"pet_owner":   "Tutor",
		"pet_adopter": "Adotante",
	}
	base := map[string][2]int{
		"owner":       {8, 4},
		"vet":         {18, 10},
		"clerk":       {9, 13},
		"delivery":    {2, 13},
		"pet_owner":   {28, 13},
		"pet_adopter": {25, 5},
	}
	target := map[string][2]int{
		"retail_inventory": {10, 13},
		"clinic":           {18, 10},
		"adoption":         {25, 6},
		"delivery_ops":     {3, 13},
		"manual":           {8, 4},
	}
	groupByRole := make(map[string]string)
	for _, event := range events {
		if event.ActorRole.Valid {
			group := "manual"
			if raw, ok := event.Metadata["group"].(string); ok {
				group = raw
			}
			if _, exists := groupByRole[event.ActorRole.String]; !exists {
				groupByRole[event.ActorRole.String] = group
			}
		}
	}
	activeByRole := map[string]subscription{}
	for _, sub := range subs {
		if sub.Status == "active" {
			if _, exists := activeByRole[sub.Role]; !exists {
				activeByRole[sub.Role] = sub
			}
		}
	}
	var result []actor
	for _, role := range roleOrder {
		sub, active := activeByRole[role]
		id := "npc-" + role
		name := roleNames[role]
		if active {
			id = sub.ID
			if strings.TrimSpace(sub.DisplayName) != "" {
				name = sub.DisplayName
			}
		}
		start := base[role]
		group := groupByRole[role]
		if group == "" {
			group = "manual"
		}
		dest := target[group]
		result = append(result, actor{
			ID:      id,
			Role:    role,
			Name:    name,
			Sprite:  role,
			X:       start[0],
			Y:       start[1],
			TargetX: dest[0],
			TargetY: dest[1],
			Status:  group,
		})
	}
	return result
}

func inventory(events []opsEvent) []inventoryItem {
	stock := map[string]inventoryItem{
		"prod-rabbit-hay":         {ID: "prod-rabbit-hay", Name: "Feno premium", StockQty: 6, Price: 3490},
		"prod-flea-combo":         {ID: "prod-flea-combo", Name: "Combo antipulgas", StockQty: 8, Price: 7990},
		"prod-dog-food-sensitive": {ID: "prod-dog-food-sensitive", Name: "Racao sensivel 10kg", StockQty: 12, Price: 18990},
		"prod-cat-litter":         {ID: "prod-cat-litter", Name: "Areia biodegradavel", StockQty: 25, Price: 4990},
	}
	for _, event := range events {
		product, ok := event.Metadata["product"].(string)
		if !ok {
			continue
		}
		delta, ok := number(event.Metadata["stockDelta"])
		if !ok {
			continue
		}
		for key, item := range stock {
			if strings.Contains(product, item.Name) || strings.Contains(item.Name, strings.Split(product, " ")[0]) {
				item.StockQty += delta
				stock[key] = item
				break
			}
		}
	}
	return []inventoryItem{
		stock["prod-rabbit-hay"],
		stock["prod-flea-combo"],
		stock["prod-dog-food-sensitive"],
		stock["prod-cat-litter"],
	}
}

func number(value any) (int, bool) {
	switch typed := value.(type) {
	case float64:
		return int(typed), true
	case int:
		return typed, true
	case string:
		parsed, err := strconv.Atoi(typed)
		return parsed, err == nil
	default:
		return 0, false
	}
}

func queryInt(r *http.Request, key string, fallback int) int {
	value := r.URL.Query().Get(key)
	if value == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(value)
	if err != nil || parsed < 1 || parsed > 100 {
		return fallback
	}
	return parsed
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func writeError(w http.ResponseWriter, err error) {
	writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
}
