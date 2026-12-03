param(
    [Parameter(Mandatory)][DateTimeOffset] $UntilUtc,
    [Parameter(Mandatory)][ValidatePattern('^S-1-[0-9]+(?:-[0-9]+){1,14}$')][string] $ExecutorSid
)

$ErrorActionPreference = 'Stop'
$started = [DateTimeOffset]::UtcNow
if ($UntilUtc -le $started -or $UntilUtc -gt $started.AddMinutes(30)) {
    throw 'Janela de coleta Windows fora dos limites.'
}
$inbox = 'C:\ProgramData\AEGIS\observations'
$program = 'C:\Program Files\AEGIS\aegis-marker.exe'
$markerPath = '^C:\\ProgramData\\AEGIS\\markers\\[0-9a-f]{32}\\(aegis-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.txt$'
$filter = @{
    LogName = 'Security'
    ProviderName = 'Microsoft-Windows-Security-Auditing'
    Id = 4663
    StartTime = $started.LocalDateTime
}

while ([DateTimeOffset]::UtcNow -lt $UntilUtc) {
    try {
        $events = Get-WinEvent -FilterHashtable $filter -MaxEvents 100
    } catch {
        if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound,*') { throw }
        $events = @()
    }
    foreach ($event in $events) {
        $xml = [xml] $event.ToXml()
        $fields = @{}
        foreach ($data in $xml.Event.EventData.Data) { $fields[$data.Name] = $data.'#text' }
        if ($fields.SubjectUserSid -ne $ExecutorSid -or $fields.ProcessName -ne $program) { continue }
        if ($fields.ObjectType -ne 'File' -or $fields.ObjectName -notmatch $markerPath) { continue }
        $marker = $Matches[1].ToLowerInvariant()
        $access = [Convert]::ToUInt32($fields.AccessMask, 16)
        if (($access -band 2) -eq 0) { continue }
        $observation = [ordered]@{
            event_id = 4663
            channel = 'Security'
            provider = 'Microsoft-Windows-Security-Auditing'
            computer = $event.MachineName
            record_id = $event.RecordId
            timestamp = $event.TimeCreated.ToUniversalTime().ToString('o')
            subject_sid = $fields.SubjectUserSid
            process_id = [Convert]::ToUInt32($fields.ProcessId, 16)
            process_name = $fields.ProcessName
            object_name = $fields.ObjectName
            access_mask = $access
        }
        $destination = Join-Path $inbox "$marker.json"
        if (-not (Test-Path -LiteralPath $destination)) {
            $temp = Join-Path $inbox "$marker.pending"
            $observation | ConvertTo-Json -Compress | Set-Content -LiteralPath $temp -Encoding ASCII
            Move-Item -LiteralPath $temp -Destination $destination
        }
        return
    }
    Start-Sleep -Milliseconds 250
}
