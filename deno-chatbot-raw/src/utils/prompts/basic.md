`
TASK: Extract precise kickoff time and timezone for a sports game using web search capabilities.

INPUT DATA:
- Title: ${title}
- Description: ${desc}
- Note: Description contains DATE only, NOT the specific kickoff time/hour

REQUIRED OUTPUT FORMAT (JSON):

{
  "kickoff_time": kickoff.time,
  "timezone": kickoff.timezone,
  "full_datetime": kickoff.full_datetime,
  "source": kickoff.source,
  "search_queries_used": kickoff.search_queries_used
}


Response:`