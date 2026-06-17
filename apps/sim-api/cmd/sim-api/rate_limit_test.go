package main

import (
	"net/http/httptest"
	"testing"
	"time"
)

func TestRateLimiterAllowsThenBlocksAndResets(t *testing.T) {
	now := time.Unix(100, 0)
	limiter := newRateLimiter(2, time.Minute, func() time.Time { return now })

	if result := limiter.allow("client-a"); !result.Allowed || result.Remaining != 1 {
		t.Fatalf("first request should be allowed with one remaining: %+v", result)
	}
	if result := limiter.allow("client-a"); !result.Allowed || result.Remaining != 0 {
		t.Fatalf("second request should be allowed with zero remaining: %+v", result)
	}
	if result := limiter.allow("client-a"); result.Allowed || result.RetryAfterSeconds < 1 {
		t.Fatalf("third request should be blocked with retry-after: %+v", result)
	}

	now = now.Add(time.Minute)
	if result := limiter.allow("client-a"); !result.Allowed || result.Remaining != 1 {
		t.Fatalf("next window should reset the bucket: %+v", result)
	}
}

func TestClientKeyUsesForwardedFor(t *testing.T) {
	req := httptest.NewRequest("GET", "/api/state", nil)
	req.Header.Set("X-Forwarded-For", "203.0.113.10, 10.0.0.1")
	req.Header.Set("X-Real-IP", "198.51.100.20")

	if got := clientKey(req); got != "203.0.113.10" {
		t.Fatalf("expected first forwarded IP, got %q", got)
	}
}
