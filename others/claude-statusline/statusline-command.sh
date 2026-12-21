#!/bin/bash
input=$(cat)

model=$(echo "$input" | jq -r '.model.display_name // "Claude"')
used=$(echo "$input" | jq -r '.context_window.used_percentage // empty')
cost=$(echo "$input" | jq -r '.cost.total_cost_usd // empty')
hit_ratio=$(echo "$input" | jq -r '.prompt_cache.hit_ratio // empty')
cache_requests=$(echo "$input" | jq -r '.prompt_cache.requests // empty')
cache_misses=$(echo "$input" | jq -r '.prompt_cache.misses // empty')
cache_read=$(echo "$input" | jq -r '.context_window.current_usage.cache_read_input_tokens // empty')
cache_creation=$(echo "$input" | jq -r '.context_window.current_usage.cache_creation_input_tokens // empty')

line="$model"

if [ -n "$cost" ]; then
  line="$line | \$$(awk -v c="$cost" 'BEGIN{printf "%.4f", c}')"
fi

if [ -n "$used" ]; then
  line="$line | Context: $(printf '%.0f' "$used")%"
fi

if [ -n "$hit_ratio" ]; then
  line="$line | Cache: $(awk -v r="$hit_ratio" 'BEGIN{printf "%.0f", r*100}')% hit"
  if [ -n "$cache_misses" ] && [ -n "$cache_requests" ]; then
    line="$line, ${cache_misses}miss/${cache_requests}req"
  fi
  if [ -n "$cache_read" ] || [ -n "$cache_creation" ]; then
    line="$line (${cache_read:-0}r/${cache_creation:-0}w)"
  fi
elif [ -n "$cache_read" ] || [ -n "$cache_creation" ]; then
  line="$line | Cache: ${cache_read:-0}r/${cache_creation:-0}w"
fi

printf "\033[2m%s\033[0m" "$line"
