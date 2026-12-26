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
