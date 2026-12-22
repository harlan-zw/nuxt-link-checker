<template>
  <div>
    <a href="/about">About</a>
    <a>No href</a>
    <a href="/demo/">Demo</a>
    <a href="/demo">Demo without a trailing slash</a>
    <a href="/files/report.html">Report</a>
    <a href="/files/report.html?v=1">Versioned report</a>
    <a href="/files/q%26a.html">Questions</a>
    <a href="/files/guide">Guide</a>
    <a href="/files/missing.html">Missing report</a>
    <Teleport to="body">
      <a href="/About">Teleported</a>
    </Teleport>
  </div>
</template>
