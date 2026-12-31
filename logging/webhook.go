package logging

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"reflect"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"gopkg.in/yaml.v3"
)

type WebhookAuthorConfig struct {
	Name string `xml:",chardata" yaml:"name,omitempty"`
	URL  string `xml:"url,attr,omitempty" yaml:"url,omitempty"`
}

type WebhookConfig struct {
	Enabled bool   `xml:"enabled" yaml:"enabled"`
	URL     string `xml:"url" yaml:"url"`
	// e.g. <author url="https://example.com">Author Name</author>
	Author     WebhookAuthorConfig `xml:"author,omitempty" yaml:"author,omitempty"`
	EventTypes []string            `xml:"eventTypes>event" yaml:"eventTypes"`
}

type webhookAuthor struct {
	Name string `json:"name,omitempty"`
	URL  string `json:"url,omitempty"`
}

type webhookEmbed struct {
	Author      webhookAuthor `json:"author,omitempty"`
	Title       string        `json:"title,omitempty"`
	Description string        `json:"description,omitempty"`
}

type webhookPayload struct {
	Embeds []webhookEmbed `json:"embeds"`
}

// maxEmbedDescription is the length limit Discord sets for an embed description.
const maxEmbedDescription = 4096

var webhookClient = &http.Client{Timeout: 15 * time.Second}

func encodeWebhookValue(value any) string {
	if s := reflect.ValueOf(value); s.Kind() == reflect.Array || s.Kind() == reflect.Slice {
		var sb strings.Builder
		for i := 0; i < s.Len(); i++ {
			sb.WriteString(encodeWebhookValue(s.Index(i).Interface()))
			if i < s.Len()-1 {
				sb.WriteString("\n")
			}
		}
		return sb.String()
	}

	return "  - ``" + strings.ReplaceAll(fmt.Sprintf("%v", value), "``", "` `") + "``"
}

func (w WebhookConfig) ReportEvent(eventType string, eventData map[string]any) {
	embed := webhookEmbed{
		Title: "> **" + eventType + "**",
	}

	if w.Author.Name != "" {
		embed.Author = webhookAuthor{Name: w.Author.Name, URL: w.Author.URL}
	}

	keys := make([]string, 0, len(eventData))
	for key := range eventData {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	var description strings.Builder
	for _, key := range keys {
		description.WriteString("- " + key + "\n" + encodeWebhookValue(eventData[key]) + "\n")
	}
	embed.Description = truncateText(description.String(), maxEmbedDescription)

	// Send HTTP POST request
	jsonData, err := json.Marshal(webhookPayload{Embeds: []webhookEmbed{embed}})
	if err != nil {
		Error("LOGGING", "Failed to encode webhook request:", err)
		return
	}
	resp, err := webhookClient.Post(w.URL, "application/json", strings.NewReader(string(jsonData)))
	if err != nil {
		// The URL holds the webhook's secret token, keep it out of the logs.
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			err = urlErr.Err
		}
		Error("LOGGING", "Failed to send webhook request:", err)
		return
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		Error("LOGGING", "Received non-2xx response from webhook:", resp.Status)
	}
	if err := resp.Body.Close(); err != nil {
		Error("LOGGING", "Failed to close webhook response body:", err)
	}
}

// truncateText shortens text to at most limit characters.
func truncateText(text string, limit int) string {
	if utf8.RuneCountInString(text) <= limit {
		return text
	}
	return string([]rune(text)[:limit-1]) + "…"
}

func (w WebhookConfig) RegisterWebhook() {
	if !w.Enabled {
		return
	}
	RegisterEventCallback(w.EventTypes, func(eventType string, eventData map[string]any) {
		w.ReportEvent(eventType, eventData)
	})
}

func (a *WebhookAuthorConfig) UnmarshalYAML(value *yaml.Node) error {
	if value.Kind == yaml.ScalarNode {
		a.Name = value.Value
		a.URL = ""
		return nil
	}

	var decoded struct {
		Name string `yaml:"name"`
		URL  string `yaml:"url"`
	}
	if err := value.Decode(&decoded); err != nil {
		return err
	}

	a.Name = decoded.Name
	a.URL = decoded.URL
	return nil
}
