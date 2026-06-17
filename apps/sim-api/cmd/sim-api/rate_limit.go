package main

import (
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

type rateLimitResult struct {
	Allowed           bool
	Remaining         int
	ResetAt           time.Time
	RetryAfterSeconds int
	Limit             int
}

type rateLimitBucket struct {
	WindowStart time.Time
	Count       int
}

type rateLimiter struct {
	mu      sync.Mutex
	window  time.Duration
	max     int
	now     func() time.Time
	buckets map[string]rateLimitBucket
}

func newRateLimiter(max int, window time.Duration, now func() time.Time) *rateLimiter {
	return &rateLimiter{
		window:  window,
		max:     max,
		now:     now,
		buckets: make(map[string]rateLimitBucket),
	}
}

func (l *rateLimiter) allow(key string) rateLimitResult {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	windowStart := now.Truncate(l.window)
	bucket, ok := l.buckets[key]
	if !ok || !bucket.WindowStart.Equal(windowStart) {
		bucket = rateLimitBucket{WindowStart: windowStart, Count: 1}
	} else {
		bucket.Count++
	}
	l.buckets[key] = bucket

	resetAt := bucket.WindowStart.Add(l.window)
	retryAfter := int((resetAt.Sub(now) + time.Second - time.Nanosecond) / time.Second)
	if retryAfter < 1 {
		retryAfter = 1
	}
	remaining := l.max - bucket.Count
	if remaining < 0 {
		remaining = 0
	}

	if len(l.buckets) > 10000 {
		for storedKey, storedBucket := range l.buckets {
			if !storedBucket.WindowStart.Add(l.window).After(now) {
				delete(l.buckets, storedKey)
			}
		}
	}

	return rateLimitResult{
		Allowed:           bucket.Count <= l.max,
		Remaining:         remaining,
		ResetAt:           resetAt,
		RetryAfterSeconds: retryAfter,
		Limit:             l.max,
	}
}

func clientKey(r *http.Request) string {
	if value := firstHeaderPart(r.Header.Get("X-Forwarded-For")); value != "" {
		return value
	}
	if value := cleanHeaderValue(r.Header.Get("X-Real-IP")); value != "" {
		return value
	}
	if value := cleanHeaderValue(r.Header.Get("CF-Connecting-IP")); value != "" {
		return value
	}
	return "local"
}

func setRateLimitHeaders(w http.ResponseWriter, result rateLimitResult) {
	w.Header().Set("X-RateLimit-Limit", strconv.Itoa(result.Limit))
	w.Header().Set("X-RateLimit-Remaining", strconv.Itoa(result.Remaining))
	w.Header().Set("X-RateLimit-Reset", strconv.FormatInt(result.ResetAt.Unix(), 10))
}

func firstHeaderPart(value string) string {
	if value == "" {
		return ""
	}
	return cleanHeaderValue(strings.Split(value, ",")[0])
}

func cleanHeaderValue(value string) string {
	value = strings.TrimSpace(value)
	value = strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, value)
	return strings.TrimSpace(value)
}
