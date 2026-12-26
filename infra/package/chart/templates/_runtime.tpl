{{- define "opencrane.runtimeEnvironment" -}}
{{- /* A previous release put the Approver URL in both Helm values and the runtime
Secret. Override the inherited address without editing the Secret needed for rollback. */ -}}
{{- $shared := omit (.Values.runtimeSettings | default dict) "MODEL_DECISION_URL" -}}
{{- if .Release.IsUpgrade }}
- name: MODEL_DECISION_URL
  value: ""
{{- end }}
{{- range $name, $value := $shared }}
- name: {{ $name | quote }}
  value: {{ $value | quote }}
{{- end }}
{{- end }}

{{- /* The two containers share Pod loopback. Keep command traffic off the Service. */ -}}
{{- define "opencrane.commandPort" -}}43008{{- end -}}

{{- /* Use the same internal port for the Budget listener, route and dispatcher. */ -}}
{{- define "opencrane.budgetSettlementPort" -}}43005{{- end -}}

{{- /* Only the dispatcher may ask Agent Gateway to prepare a saved night. */ -}}
{{- define "opencrane.maintenancePort" -}}43007{{- end -}}

{{- /* Keep the TLS endpoint and its two persistent Secrets private to this installation. */ -}}
{{- define "opencrane.keyCheckPort" -}}43009{{- end -}}
{{- define "opencrane.keyCheckSuffix" -}}
{{- with .Values.keyCheckRevision -}}{{ printf "-%s" . }}{{- end -}}
{{- end -}}
{{- define "opencrane.keyCheckClient" -}}
gateway-key-check-server{{ include "opencrane.keyCheckSuffix" . }}
{{- end -}}
{{- define "opencrane.keyCheckListener" -}}
gateway-key-check-agent-gateway{{ include "opencrane.keyCheckSuffix" . }}
{{- end -}}

{{- define "opencrane.keyCheckFiles" -}}
- { name: GATEWAY_KEY_CHECK_CA_FILE, value: /run/gateway-key-check/ca.crt }
- { name: GATEWAY_KEY_CHECK_CERT_FILE, value: /run/gateway-key-check/tls.crt }
- { name: GATEWAY_KEY_CHECK_KEY_FILE, value: /run/gateway-key-check/tls.key }
{{- end -}}

{{- define "opencrane.keyCheckVolume" -}}
- name: {{ . }}
  secret:
    secretName: {{ . }}
    defaultMode: 288
    items:
      - { key: ca.crt, path: ca.crt }
      - { key: tls.crt, path: tls.crt }
      - { key: tls.key, path: tls.key }
{{- end -}}
