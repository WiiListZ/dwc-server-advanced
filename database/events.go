package database

import (
	"context"
	"dwc-server-advanced/common"
	"dwc-server-advanced/logging"
	"time"
)

const (
	insertEventQuery = `
		INSERT INTO events (event_type, event_data) 
		VALUES ($1, $2) 
		RETURNING id`

	// insertEventTimeout keeps an unreachable database from piling up events
	// or from blocking the shutdown of the server.
	insertEventTimeout = 10 * time.Second
)

func (c *Connection) InsertEvent(eventType string, eventData map[string]any) (int, error) {
	if eventData == nil {
		eventData = map[string]any{}
	}
	ctx, cancel := context.WithTimeout(c.ctx, insertEventTimeout)
	defer cancel()

	var eventId int
	err := c.pool.QueryRow(ctx, insertEventQuery, eventType, eventData).Scan(&eventId)
	if err != nil {
		return 0, err
	}
	return eventId, nil
}

// RecordEvents stores every event of the activity log while event logging is
// enabled in the settings. It must be called once per process.
func (c *Connection) RecordEvents() {
	logging.RegisterEventCallback(StoredEventTypes(), func(eventType string, eventData map[string]any) {
		if !common.GetConfig().EventReporting.LogToDatabase {
			return
		}
		if _, err := c.InsertEvent(eventType, eventData); err != nil {
			logging.Error("DATABASE", "Failed to store event", eventType+":", err)
		}
	})
}
