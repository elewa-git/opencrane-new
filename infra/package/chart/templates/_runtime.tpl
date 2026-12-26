{{- define "opencrane.runtimeEnvironment" -}}
{{- /* Override old defaults without replacing credentials in the installed Secret. */ -}}
{{- range $name, $value := . }}
- name: {{ $name | quote }}
  value: {{ $value | quote }}
{{- end }}
{{- end }}

{{- /* Use the same internal port for the Budget listener, route and dispatcher. */ -}}
{{- define "opencrane.budgetSettlementPort" -}}43005{{- end -}}

{{- /* Only the dispatcher may ask Agent Gateway to prepare a saved night. */ -}}
{{- define "opencrane.maintenancePort" -}}43007{{- end -}}
